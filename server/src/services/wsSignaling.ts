import type http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';
import { recordAudit } from './audit.js';
import { type UserRole, verifySessionToken } from './crypto.js';

interface SocketUser {
  id: string;
  role: UserRole;
  fullName: string;
}

interface RoomPeer {
  ws: WebSocket;
  user: SocketUser;
}

interface SignalMessage {
  type:
    | 'join'
    | 'offer'
    | 'answer'
    | 'ice-candidate'
    | 'call-mode-change'
    | 'media-state'
    | 'call-ended';
  consultationId?: string;
  payload?: unknown;
}

const uuidSchema = z.string().uuid();

function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

async function authenticateUpgrade(req: http.IncomingMessage): Promise<SocketUser | null> {
  const cookies = parseCookieHeader(req.headers.cookie);
  let token: string | undefined = cookies[SESSION_COOKIE_NAME];

  if (!token && req.url) {
    try {
      const url = new URL(req.url, 'http://localhost');
      token = url.searchParams.get('token') ?? undefined;
    } catch {
      // ignore malformed url
    }
  }

  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const res = await pool.query<{
    id: string;
    role: UserRole;
    full_name: string;
    is_active: boolean;
  }>('SELECT id, role, full_name, is_active FROM users WHERE id = $1', [payload.sub]);

  const row = res.rows[0];
  if (!row || !row.is_active) return null;
  return { id: row.id, role: row.role, fullName: row.full_name };
}

export function attachWebSocketSignaling(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  const rooms = new Map<string, Set<RoomPeer>>();

  server.on('upgrade', (req, socket, head) => {
    const reqPath = req.url ? req.url.split('?')[0] : '';
    if (reqPath !== '/ws') {
      socket.destroy();
      return;
    }

    authenticateUpgrade(req)
      .then((user) => {
        if (!user) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, user);
        });
      })
      .catch(() => {
        socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
        socket.destroy();
      });
  });

  wss.on('connection', (ws: WebSocket, user: SocketUser) => {
    let joinedRoomId: string | null = null;
    let selfPeer: RoomPeer | null = null;

    const leaveCurrentRoom = () => {
      if (!joinedRoomId || !selfPeer) return;
      const room = rooms.get(joinedRoomId);
      if (room) {
        room.delete(selfPeer);
        for (const other of room) {
          if (other.ws.readyState === WebSocket.OPEN) {
            other.ws.send(
              JSON.stringify({
                type: 'peer-left',
                consultationId: joinedRoomId,
                userId: user.id,
                role: user.role,
                fullName: user.fullName
              })
            );
          }
        }
        if (room.size === 0) {
          rooms.delete(joinedRoomId);
        }
      }
      joinedRoomId = null;
      selfPeer = null;
    };

    ws.on('message', async (raw) => {
      let msg: SignalMessage;
      try {
        msg = JSON.parse(raw.toString()) as SignalMessage;
      } catch {
        ws.send(JSON.stringify({ type: 'error', code: 'BAD_JSON', message: 'Invalid JSON' }));
        return;
      }

      if (msg.type === 'join') {
        const idCheck = uuidSchema.safeParse(msg.consultationId);
        if (!idCheck.success) {
          ws.send(
            JSON.stringify({ type: 'error', code: 'BAD_REQUEST', message: 'Invalid consultationId' })
          );
          return;
        }

        const consultationId = idCheck.data;
        const cRes = await pool.query<{
          id: string;
          patient_user_id: string;
          doctor_user_id: string;
          status: string;
        }>(
          'SELECT id, patient_user_id, doctor_user_id, status FROM consultations WHERE id = $1',
          [consultationId]
        );
        const consultation = cRes.rows[0];
        if (!consultation) {
          ws.send(
            JSON.stringify({ type: 'error', code: 'NOT_FOUND', message: 'Consultation not found' })
          );
          return;
        }

        const authorized =
          consultation.patient_user_id === user.id || consultation.doctor_user_id === user.id;

        if (!authorized) {
          await recordAudit({
            actorUserId: user.id,
            actorRole: user.role,
            action: 'CALL_JOIN_DENIED',
            entityType: 'consultation',
            entityId: consultationId
          });
          ws.send(
            JSON.stringify({
              type: 'error',
              code: 'FORBIDDEN',
              message: 'Forbidden: you cannot join another patient or doctor consultation.'
            })
          );
          return;
        }

        if (joinedRoomId && joinedRoomId !== consultationId) {
          leaveCurrentRoom();
        }

        let room = rooms.get(consultationId);
        if (!room) {
          room = new Set<RoomPeer>();
          rooms.set(consultationId, room);
        }

        // Remove stale connections from same user if rejoining
        for (const existing of [...room]) {
          if (existing.user.id === user.id && existing.ws !== ws) {
            room.delete(existing);
          }
        }

        selfPeer = { ws, user };
        joinedRoomId = consultationId;

        const existingPeers = [...room]
          .filter((p) => p.ws !== ws && p.ws.readyState === WebSocket.OPEN)
          .map((p) => ({
            userId: p.user.id,
            role: p.user.role,
            fullName: p.user.fullName
          }));

        room.add(selfPeer);

        ws.send(
          JSON.stringify({
            type: 'joined',
            consultationId,
            peers: existingPeers
          })
        );

        for (const other of room) {
          if (other.ws !== ws && other.ws.readyState === WebSocket.OPEN) {
            other.ws.send(
              JSON.stringify({
                type: 'peer-joined',
                consultationId,
                userId: user.id,
                role: user.role,
                fullName: user.fullName
              })
            );
          }
        }
        return;
      }

      if (!joinedRoomId || msg.consultationId !== joinedRoomId) {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'NOT_IN_ROOM',
            message: 'Join an authorized consultation room first'
          })
        );
        return;
      }

      const room = rooms.get(joinedRoomId);
      if (!room) return;

      for (const other of room) {
        if (other.ws !== ws && other.ws.readyState === WebSocket.OPEN) {
          other.ws.send(
            JSON.stringify({
              type: msg.type,
              consultationId: joinedRoomId,
              fromUserId: user.id,
              fromRole: user.role,
              payload: msg.payload ?? null
            })
          );
        }
      }
    });

    ws.on('close', leaveCurrentRoom);
    ws.on('error', leaveCurrentRoom);
  });

  return wss;
}
