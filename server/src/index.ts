import http from 'http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { attachWebSocketSignaling } from './services/wsSignaling.js';

const app = createApp();
const server = http.createServer(app);
attachWebSocketSignaling(server);

server.listen(env.PORT, () => {
  console.log(`RuralCare API + WebSocket signaling server running on http://localhost:${env.PORT}`);
});
