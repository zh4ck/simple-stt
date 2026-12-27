import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { attachLiveTranscription } from './live-server.js';

const port = Number(process.env.PORT ?? 3000);
const apiKey = process.env.GEMINI_API_KEY?.trim();
const maxBytes = 8 * 1024 * 1024;
const audioTypes = new Map([
  ['audio/webm', 'audio/webm'], ['audio/ogg', 'audio/ogg'], ['audio/mp4', 'audio/m4a'],
]);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/live.js', ['live.js', 'text/javascript; charset=utf-8']],
  ['/pcm-worklet.js', ['pcm-worklet.js', 'text/javascript; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
  ['/assets/penyanyi-pagi.webp', ['assets/penyanyi-pagi.webp', 'image/webp']],
  ['/assets/mesin-tik.webp', ['assets/mesin-tik.webp', 'image/webp']],
  ['/assets/serat.webp', ['assets/serat.webp', 'image/webp']],
  ['/assets/shrikhand.woff2', ['assets/shrikhand.woff2', 'font/woff2']],
  ['/assets/dm-sans.woff2', ['assets/dm-sans.woff2', 'font/woff2']],
]);

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function transcribe(req, res) {
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    return json(res, 403, { error: 'Buka aplikasi langsung untuk merekam.' });
  }
  if (!apiKey) {
    return json(res, 503, { error: 'Isi GEMINI_API_KEY di .env, lalu jalankan ulang server.' });
  }
  const mime = audioTypes.get(req.headers['content-type']?.split(';')[0]);
  if (!mime) return json(res, 415, { error: 'Format rekaman tidak didukung.' });

  const tooLarge = { error: 'Rekaman terlalu besar (maks. 8 MB). Coba rekam lebih singkat.' };
  if (Number(req.headers['content-length']) > maxBytes) return json(res, 413, tooLarge);
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      res.setHeader('Connection', 'close');
      return json(res, 413, tooLarge);
    }
    chunks.push(chunk);
  }
  if (!size) return json(res, 400, { error: 'Rekaman kosong. Coba rekam lagi.' });

  const upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      model: 'gemini-transcribe-1',
      store: false,
      input: [{ type: 'audio', mime_type: mime, data: Buffer.concat(chunks, size).toString('base64') }],
    }),
  });
  if (!upstream.ok) {
    await upstream.body?.cancel();
    if (upstream.status === 429) {
      return json(res, 429, { error: 'Kuota Gemini tercapai atau terlalu banyak permintaan. Coba lagi nanti.' });
    }
    if ([401, 403].includes(upstream.status)) {
      return json(res, 502, { error: 'Gemini menolak akses. Periksa API key dan izin proyek di Google AI Studio.' });
    }
    console.error(`Gemini HTTP ${upstream.status}`);
    return json(res, 502, { error: 'Gemini tidak bisa memproses rekaman ini. Coba rekam lagi.' });
  }
  const result = await upstream.json();
  if (result.status !== 'completed' || !Array.isArray(result.steps)) {
    return json(res, 502, { error: 'Gemini belum menyelesaikan transkripsi. Coba lagi.' });
  }
  const text = result.steps.filter(step => step.type === 'model_output')
    .flatMap(step => step.content ?? [])
    .filter(part => part.type === 'text')
    .map(part => part.text).join('').trim();
  return json(res, 200, { text });
}

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'POST' && req.url === '/api/transcribe') return await transcribe(req, res);
    const asset = req.method === 'GET' && assets.get(req.url);
    if (!asset) return json(res, 404, { error: 'Halaman tidak ditemukan.' });
    const [file, mime] = asset;
    const body = await readFile(new URL(`./public/${file}`, import.meta.url));
    res.writeHead(200, { 'Content-Type': mime });
    res.end(body);
  } catch (error) {
    if (res.destroyed) return;
    const timeout = error.name === 'TimeoutError';
    json(res, timeout ? 504 : 502, {
      error: timeout ? 'Gemini terlalu lama merespons. Coba rekaman yang lebih singkat.' : 'Koneksi ke layanan terputus. Coba lagi.',
    });
  }
});
attachLiveTranscription(server, apiKey, port);
server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
