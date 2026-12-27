const disconnected = 'Koneksi Live terputus. Coba sambungkan lagi.';

export async function openLive(stream, audio, { preview, done, error }) {
  await audio.audioWorklet.addModule('/pcm-worklet.js');
  const mic = audio.createMediaStreamSource(stream);
  const pcm = new AudioWorkletNode(audio, 'mic-pcm', { channelCount: 1, channelCountMode: 'explicit' });
  const url = new URL('/api/transcribe/live', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url);
  let settled = false;
  let ready = false;
  let flushTimer;
  let connectTimer;

  return new Promise((resolve, reject) => {
    function finish(result, failed) {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      clearTimeout(flushTimer);
      mic.disconnect();
      pcm.disconnect();
      pcm.port.close();
      socket.close();
      if (!ready) reject(new Error(result));
      else if (failed) error(result);
      else done(result);
    }
    connectTimer = setTimeout(() => finish('Gemini Live terlalu lama tersambung. Coba lagi.', true), 15_000);
    socket.addEventListener('close', () => finish(disconnected, true));
    socket.addEventListener('error', () => finish(disconnected, true));
    socket.addEventListener('message', ({ data }) => {
      const { type, text } = JSON.parse(data);
      if (type === 'ready' && !ready) {
        clearTimeout(connectTimer);
        mic.connect(pcm).connect(audio.destination); // Worklet output stays silent.
        ready = true;
        resolve({ stop() {
          flushTimer = setTimeout(() => finish('Audio Live tidak bisa diselesaikan. Coba lagi.', true), 2000);
          pcm.port.postMessage('stop');
        }, cancel: () => finish('Mikrofon terputus. Coba rekam lagi.', true) });
      } else if (type === 'preview') preview(text);
      else if (type === 'done' || type === 'error') finish(text, type === 'error');
    });
    pcm.addEventListener('processorerror', () => finish('Perekaman Live gagal. Coba rekam lagi.', true));
    pcm.port.onmessage = ({ data }) => {
      if (socket.readyState !== WebSocket.OPEN) return finish(disconnected, true);
      if (socket.bufferedAmount > 256 * 1024) {
        return finish('Koneksi terlalu lambat untuk Live. Coba mode Setelah Stop.', true);
      }
      if (data === 'stop') {
        clearTimeout(flushTimer);
        mic.disconnect();
        pcm.disconnect();
        for (const track of stream.getTracks()) track.stop();
      }
      socket.send(data);
    };
  });
}
