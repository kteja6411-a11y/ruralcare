import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Mic, MicOff, PhoneOff, Video, VideoOff, Volume2 } from 'lucide-react';
import { api, ApiError, type CallMode, type ConsultationItem } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

interface PeerInfo {
  userId: string;
  role: string;
  fullName: string;
}

export const ConsultationRoomPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();

  const [consultation, setConsultation] = useState<ConsultationItem | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [callMode, setCallMode] = useState<CallMode>('VIDEO');
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [mediaSimulated, setMediaSimulated] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [peerLeftNotice, setPeerLeftNotice] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const loadConsultation = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setForbidden(false);
    setError(null);
    try {
      const res = await api.getConsultation(id);
      setConsultation(res.consultation);
      setCallMode(res.consultation.call_mode);
      if (res.consultation.call_mode === 'AUDIO_ONLY') {
        setCameraOff(true);
      }
      if (res.consultation.status === 'BOOKED') {
        const updated = await api.updateConsultationStatus(id, { status: 'IN_PROGRESS' });
        setConsultation((prev) => (prev ? { ...prev, status: updated.consultation.status } : prev));
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        setForbidden(true);
      } else {
        setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
      }
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    if (user && id) {
      void loadConsultation();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, id, loadConsultation]);

  useEffect(() => {
    if (!consultation || !user || forbidden) return;

    let cancelled = false;

    const cleanupMediaAndSockets = () => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
        localStreamRef.current = null;
      }
    };

    const startSession = async () => {
      // Attempt real WebRTC local media; gracefully fall back to Simulated (Demo) mode if hardware unavailable
      let stream: MediaStream | null = null;
      try {
        if (navigator.mediaDevices?.getUserMedia) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: consultation.call_mode === 'VIDEO'
          });
        }
      } catch {
        stream = null;
      }

      if (cancelled) {
        stream?.getTracks().forEach((tr) => tr.stop());
        return;
      }

      if (stream) {
        localStreamRef.current = stream;
        setMediaSimulated(false);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      } else {
        setMediaSimulated(true);
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      const ensurePeerConnection = () => {
        if (pcRef.current) return pcRef.current;
        const pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
        });
        if (localStreamRef.current) {
          localStreamRef.current.getTracks().forEach((tr) => {
            pc.addTrack(tr, localStreamRef.current!);
          });
        }
        pc.ontrack = (ev) => {
          if (remoteVideoRef.current && ev.streams[0]) {
            remoteVideoRef.current.srcObject = ev.streams[0];
          }
        };
        pc.onicecandidate = (ev) => {
          if (ev.candidate && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'ice-candidate',
                consultationId: consultation.id,
                payload: ev.candidate
              })
            );
          }
        };
        pcRef.current = pc;
        return pc;
      };

      ws.onopen = () => {
        if (cancelled) return;
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'join', consultationId: consultation.id }));
      };

      ws.onclose = () => {
        if (!cancelled) setWsConnected(false);
      };

      ws.onmessage = async (event) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            peers?: PeerInfo[];
            userId?: string;
            role?: string;
            fullName?: string;
            payload?: unknown;
            code?: string;
            message?: string;
          };

          if (msg.type === 'error' && msg.code === 'FORBIDDEN') {
            setForbidden(true);
            return;
          }

          if (msg.type === 'joined') {
            const initialPeers = msg.peers ?? [];
            setPeers(initialPeers);
            if (initialPeers.length > 0 && localStreamRef.current) {
              const pc = ensurePeerConnection();
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              ws.send(
                JSON.stringify({
                  type: 'offer',
                  consultationId: consultation.id,
                  payload: offer
                })
              );
            }
          } else if (msg.type === 'peer-joined' && msg.userId && msg.role && msg.fullName) {
            setPeerLeftNotice(false);
            setPeers((prev) => [
              ...prev.filter((p) => p.userId !== msg.userId),
              { userId: msg.userId!, role: msg.role!, fullName: msg.fullName! }
            ]);
          } else if (msg.type === 'peer-left' && msg.userId) {
            setPeers((prev) => prev.filter((p) => p.userId !== msg.userId));
            setPeerLeftNotice(true);
          } else if (msg.type === 'offer' && msg.payload) {
            const pc = ensurePeerConnection();
            await pc.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            ws.send(
              JSON.stringify({
                type: 'answer',
                consultationId: consultation.id,
                payload: answer
              })
            );
          } else if (msg.type === 'answer' && msg.payload) {
            const pc = ensurePeerConnection();
            await pc.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
          } else if (msg.type === 'ice-candidate' && msg.payload) {
            const pc = ensurePeerConnection();
            await pc.addIceCandidate(msg.payload as RTCIceCandidateInit);
          } else if (msg.type === 'call-mode-change' && msg.payload) {
            const nextMode = (msg.payload as { callMode: CallMode }).callMode;
            setCallMode(nextMode);
            if (nextMode === 'AUDIO_ONLY') setCameraOff(true);
          }
        } catch {
          // Ignore malformed signaling messages
        }
      };
    };

    void startSession();

    return () => {
      cancelled = true;
      cleanupMediaAndSockets();
    };
  }, [consultation?.id, user?.id, forbidden]);

  if (authLoading || loading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }

  if (!user) {
    return <Navigate to={`/login?next=${encodeURIComponent(`/consultations/${id ?? ''}`)}`} replace />;
  }

  if (forbidden) {
    return (
      <section
        role="alert"
        className="mx-auto max-w-xl rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-6 sm:p-8"
      >
        <h1 className="text-2xl font-bold text-[#10231F]">{t('consultations.unauthorizedTitle')}</h1>
        <p className="mt-2 text-base text-[#10231F]">{t('consultations.unauthorizedDesc')}</p>
        <Link
          to={user.role === 'doctor' ? '/doctor' : '/consultations'}
          className="mt-5 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white"
        >
          {user.role === 'doctor' ? t('nav.doctorQueue') : t('nav.myCalls')}
        </Link>
      </section>
    );
  }

  if (!consultation) {
    return (
      <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm">
        {error ?? t('common.errorGeneric')}
      </div>
    );
  }

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((tr) => {
      tr.enabled = !next;
    });
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    setCameraOff(next);
    localStreamRef.current?.getVideoTracks().forEach((tr) => {
      tr.enabled = !next;
    });
  };

  const switchCallMode = async (nextMode: CallMode) => {
    setCallMode(nextMode);
    if (nextMode === 'AUDIO_ONLY') {
      setCameraOff(true);
      localStreamRef.current?.getVideoTracks().forEach((tr) => {
        tr.enabled = false;
      });
    } else {
      setCameraOff(false);
      localStreamRef.current?.getVideoTracks().forEach((tr) => {
        tr.enabled = true;
      });
    }

    wsRef.current?.send(
      JSON.stringify({
        type: 'call-mode-change',
        consultationId: consultation.id,
        payload: { callMode: nextMode }
      })
    );

    try {
      await api.updateConsultationStatus(consultation.id, { callMode: nextMode });
    } catch {
      // Ignore transient failure
    }
  };

  const handleCompleteConsultation = async () => {
    try {
      const res = await api.updateConsultationStatus(consultation.id, { status: 'COMPLETED' });
      setConsultation((prev) => (prev ? { ...prev, status: res.consultation.status } : prev));
      wsRef.current?.send(
        JSON.stringify({
          type: 'call-ended',
          consultationId: consultation.id
        })
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const counterpartName =
    user.role === 'doctor' ? consultation.family_member_name : consultation.doctor_name;

  return (
    <section aria-labelledby="room-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="room-heading" className="text-3xl font-bold text-[#10231F]">
            {t('consultations.roomTitle')}
          </h1>
          <p className="mt-1 text-base text-[#4B635E]">
            {counterpartName} · {t('consultations.roomCodeLabel')}:{' '}
            <strong className="text-[#10231F]">{consultation.room_code}</strong> ·{' '}
            {t('doctors.regLabel')} {consultation.doctor_registration_number}
          </p>
        </div>

        <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1.5 text-sm font-semibold text-[#0B6B5D]">
          {t(`consultations.statuses.${consultation.status}`)}
        </span>
      </div>

      {mediaSimulated ? (
        <div className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm text-[#10231F]">
          <p className="font-bold">{t('consultations.simulatedMediaTitle')}</p>
          <p className="mt-1">{t('consultations.simulatedMediaNote')}</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] px-4 py-3 text-sm font-semibold text-[#0B6B5D]">
          {t('consultations.realMediaActive')}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex min-h-[240px] flex-col items-center justify-center rounded-2xl border border-[#DCE6E3] bg-white p-6 text-center">
          {!mediaSimulated && callMode === 'VIDEO' && !cameraOff ? (
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="h-56 w-full rounded-xl bg-[#10231F] object-cover"
            />
          ) : (
            <div className="space-y-3">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#EAF3F1] text-[#0B6B5D]">
                <Volume2 className="h-8 w-8" />
              </div>
              <p className="text-lg font-bold text-[#10231F]">{counterpartName}</p>
              <p className="text-sm text-[#4B635E]">
                {peers.length > 0
                  ? t('consultations.peerConnected', { name: peers[0].fullName })
                  : peerLeftNotice
                    ? t('consultations.peerLeft')
                    : t('consultations.peerWaiting')}
              </p>
            </div>
          )}
        </div>

        <div className="flex min-h-[240px] flex-col items-center justify-center rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-6 text-center">
          {!mediaSimulated && callMode === 'VIDEO' && !cameraOff ? (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="h-56 w-full rounded-xl bg-[#10231F] object-cover"
            />
          ) : (
            <div className="space-y-2">
              <p className="text-lg font-bold text-[#10231F]">{user.fullName}</p>
              <p className="text-sm text-[#4B635E]">
                {callMode === 'AUDIO_ONLY' ? t('booking.audioOption') : t('booking.videoOption')}
              </p>
              <p className="text-xs font-semibold text-[#0B6B5D]">
                {wsConnected ? 'WebSocket connected' : 'Connecting...'}
              </p>
            </div>
          )}
        </div>
      </div>

      {consultation.latest_prescription_id && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-4">
          <span className="text-base font-semibold text-[#0B6B5D]">{t('rx.title')}</span>
          <Link
            to={`/prescriptions/${consultation.latest_prescription_id}`}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-[#0B6B5D] px-5 py-2 text-sm font-semibold text-white"
          >
            {t('rx.viewRxBtn')}
          </Link>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={toggleMute}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
        >
          {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          {muted ? t('consultations.unmuteBtn') : t('consultations.muteBtn')}
        </button>

        {callMode === 'VIDEO' && (
          <button
            type="button"
            onClick={toggleCamera}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
          >
            {cameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
            {cameraOff ? t('consultations.cameraOnBtn') : t('consultations.cameraOffBtn')}
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            void switchCallMode(callMode === 'VIDEO' ? 'AUDIO_ONLY' : 'VIDEO')
          }
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#EAF3F1] border border-[#CBE0DC] px-5 py-3 text-base font-semibold text-[#0B6B5D]"
        >
          {callMode === 'VIDEO'
            ? t('consultations.audioOnlySwitch')
            : t('consultations.videoSwitch')}
        </button>

        {user.role === 'doctor' && (
          <Link
            to={`/consultations/${consultation.id}/prescribe`}
            className="inline-flex min-h-[48px] items-center rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
          >
            {consultation.latest_prescription_id ? t('rx.issueCorrectionBtn') : t('rx.writeRxBtn')}
          </Link>
        )}

        {user.role === 'doctor' && consultation.status !== 'COMPLETED' && (
          <button
            type="button"
            onClick={() => void handleCompleteConsultation()}
            className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-5 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
          >
            {t('consultations.completeBtn')}
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate(user.role === 'doctor' ? '/doctor' : '/consultations')}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#DCE6E3] bg-white px-5 py-3 text-base font-semibold text-[#4B635E] hover:bg-[#F6FAF9]"
        >
          <PhoneOff className="h-5 w-5" />
          {t('consultations.endCallBtn')}
        </button>
      </div>
    </section>
  );
};
