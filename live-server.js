import { WebSocketServer } from 'ws';

const endpoint = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const setup = JSON.stringify({ setup: {
  model: 'models/gemini-transcribe-live-1',
  generationConfig: { responseModalities: ['TEXT'] },
  inputAudioTranscription: { mode: 'SMART' },
  realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
} });
const disconnected = 'Koneksi Gemini Live terputus. Periksa koneksi dan akses model di Google AI Studio, lalu coba lagi.';
const maxBacklog = 256 * 1024;

function bridge(client, apiKey) {
  let upstream;
  let stage = 'connecting';
  let text = '';
  let hasAudio = false;
  let timer;
  const send = (type, value) => client.send(JSON.stringify({ type, text: value }));
  const realtime = input => upstream.send(JSON.stringify({ realtimeInput: input }));
  function close() {
    stage = 'closed';
    clearTimeout(timer);
    upstream?.close();
  }
  function finish(type, value) {
    if (stage === 'closed') return;
    send(type, value);
    close();
    client.close();
  }
  function deadline(ms, message) {
    clearTimeout(timer);
    timer = setTimeout(() => finish('error', message), ms);
  }
  client.on('close', close);
  client.on('error', close);
  if (!apiKey) return finish('error', 'Isi GEMINI_API_KEY di .env, lalu jalankan ulang server.');

  upstream = new WebSocket(`${endpoint}?key=${encodeURIComponent(apiKey)}`);
  upstream.binaryType = 'arraybuffer';
  deadline(12_000, 'Gemini Live terlalu lama tersambung. Coba lagi.');
  upstream.addEventListener('open', () => {
    if (stage === 'connecting') upstream.send(setup);
  });
  upstream.addEventListener('error', () => finish('error', disconnected));
  upstream.addEventListener('close', () => finish('error', disconnected));
  upstream.addEventListener('message', ({ data }) => {
    if (stage === 'closed') return;
    let message;
    try {
      message = JSON.parse(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
    } catch {
      return finish('error', 'Respons Gemini Live tidak bisa dibaca. Coba lagi.');
    }
    if (message.error) return finish('error', disconnected);
    if (stage === 'connecting' && message.setupComplete) {
      stage = 'recording';
      realtime({ activityStart: {} });
      deadline(570_000, 'Sesi Gemini Live berakhir. Mulai rekaman baru.');
      send('ready');
    }
    const content = message.serverContent;
    if (!content) return;
    if (content.inputTranscription) {
      text = content.inputTranscription.text ?? '';
      if (stage === 'recording') send('preview', text);
    } else if (stage === 'recording' && content.interimInputTranscription) {
      send('preview', content.interimInputTranscription.text ?? '');
    }
    if (stage === 'finishing' && (content.generationComplete || content.turnComplete)) {
      finish('done', text);
    }
  });
  client.on('message', (data, binary) => {
    if (stage !== 'recording') return;
    if (!binary && data.toString() === 'stop') {
      if (!hasAudio) return finish('done', '');
      stage = 'finishing';
      deadline(18_000, 'Gemini Live terlalu lama menyelesaikan teks. Coba rekam lebih singkat.');
      return realtime({ activityEnd: {} });
    }
    if (!binary || data.length < 2 || data.length % 2 !== 0) {
      return finish('error', 'Format audio Live tidak valid. Coba rekam lagi.');
    }
    if (upstream.bufferedAmount > maxBacklog) {
      return finish('error', 'Koneksi terlalu lambat untuk Live. Coba mode Setelah Stop.');
    }
    hasAudio = true;
    realtime({ audio: { data: data.toString('base64'), mimeType: 'audio/pcm;rate=16000' } });
  });
}

export function attachLiveTranscription(server, apiKey, port) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 3200 });
  const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/api/transcribe/live' || !origins.has(req.headers.origin)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req, socket, head, client => bridge(client, apiKey));
  });
}
