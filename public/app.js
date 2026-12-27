const panel = document.querySelector('.recorder');
const record = document.querySelector('#record');
const label = document.querySelector('#record-label');
const elapsed = document.querySelector('#elapsed');
const status = document.querySelector('#status');
const transcript = document.querySelector('#transcript');
const copy = document.querySelector('#copy');
const model = document.querySelector('#model');
const hint = document.querySelector('#model-hint');
const maxBytes = 8 * 1024 * 1024;
const emptyText = 'Teks akan muncul di sini.';
let session;

const guide = document.querySelector('#guide');
document.querySelector('.help').onclick = () => guide.showModal();
guide.addEventListener('click', event => {
  if (event.target === guide) guide.close();
});

// The two sides of the counter mirror the same microphone history.
const meters = [...document.querySelectorAll('.meter canvas')].map(canvas => canvas.getContext('2d'));
const resting = [8, 17, 30, 22, 57, 40, 72, 29, 46, 31, 19, 36, 15, 9];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function drawLevel(bars, color) {
  for (const ctx of meters) {
    ctx.clearRect(0, 0, 208, 90);
    ctx.strokeStyle = color;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    bars.forEach((height, i) => {
      const x = 7 + 15 * i;
      ctx.moveTo(x, 45 - height / 2);
      ctx.lineTo(x, 45 + height / 2);
    });
    ctx.stroke();
  }
}

function watchLevel(current) {
  if (reducedMotion.matches || !globalThis.AudioContext) return;
  // The meter is optional: unavailable audio analysis must not prevent MediaRecorder use.
  try {
    current.audio ??= new AudioContext();
    const input = current.audio.createMediaStreamSource(current.stream);
    const analyser = current.audio.createAnalyser();
    analyser.fftSize = 1024;
    input.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const bars = new Float32Array(resting.length).fill(2);
    const activeInk = getComputedStyle(panel).getPropertyValue('--red');
    current.meter = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
      bars.copyWithin(1, 0);
      bars[0] = 2 + 74 * Math.min(1, Math.sqrt(peak * 2));
      drawLevel(bars, activeInk);
    }, 70);
  } catch (error) {
    console.warn('Meter mikrofon tidak tersedia.', error);
  }
}

const idleInk = getComputedStyle(panel).getPropertyValue('--ink');
drawLevel(resting, idleInk);

function show(state, message) {
  panel.dataset.state = state;
  record.disabled = state === 'permission' || state === 'connecting' || state === 'processing';
  model.disabled = record.disabled || state === 'recording';
  label.textContent = state === 'recording' ? 'Stop'
    : state === 'processing' ? 'Memproses…'
    : state === 'permission' ? 'Menunggu mikrofon…'
    : state === 'connecting' ? 'Menyambungkan…' : 'Mulai rekam';
  status.textContent = message;
}

function tick(start) {
  const seconds = Math.floor((performance.now() - start) / 1000);
  elapsed.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function release(current) {
  clearInterval(current.timer);
  clearInterval(current.meter);
  drawLevel(resting, idleInk);
  for (const track of current.stream.getTracks()) track.stop();
  if (current.audio) void current.audio.close();
  session = undefined;
}

function setText(text) {
  transcript.textContent = text || emptyText;
  transcript.classList.toggle('has-text', Boolean(text));
}

function complete(text) {
  setText(text);
  copy.disabled = !text;
  if (text) show('done', 'Transkripsi selesai.');
  else show('idle', 'Tidak ada teks yang dihasilkan. Coba rekam lagi.');
}

function begin(current, message) {
  session = current;
  const startedAt = performance.now();
  tick(startedAt);
  current.timer = setInterval(() => {
    tick(startedAt);
    if (current.live && performance.now() - startedAt >= 540_000) stop();
  }, 250);
  setText('');
  copy.disabled = true;
  show('recording', message);
  watchLevel(current);
}

const micMessages = {
  NotAllowedError: 'Izin mikrofon ditolak. Izinkan mikrofon di browser, lalu coba lagi.',
  NotFoundError: 'Mikrofon tidak ditemukan. Sambungkan mikrofon, lalu coba lagi.',
  NotReadableError: 'Mikrofon tidak bisa dibuka. Periksa apakah sedang dipakai aplikasi lain.',
};

async function requestMic(constraints) {
  let timer;
  let expired = false;
  const pending = navigator.mediaDevices.getUserMedia({ audio: constraints }).then(stream => {
    if (expired) for (const track of stream.getTracks()) track.stop();
    return stream;
  });
  try {
    return await Promise.race([pending, new Promise((_, reject) => {
      timer = setTimeout(() => {
        expired = true;
        reject(new DOMException('Izinkan mikrofon lewat ikon di bilah alamat, lalu coba lagi.', 'TimeoutError'));
      }, 20_000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

const permissionHint = 'Pilih Izinkan pada dialog mikrofon di browser.';

function micError(error, fallback) {
  return micMessages[error.name] ?? (error.name === 'TimeoutError' ? error.message : fallback);
}

async function startLive() {
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.AudioContext || !globalThis.AudioWorkletNode) {
    return show('error', 'Live Smart memerlukan localhost atau HTTPS dan browser yang mendukung AudioWorklet.');
  }
  show('permission', permissionHint);
  let stream;
  let audio;
  try {
    audio = new AudioContext();
    // Resume while this call still has the record button's user activation.
    void audio.resume().catch(() => {});
    stream = await requestMic({ channelCount: 1 });
    show('connecting', 'Menyambungkan ke Gemini Live…');
    const { openLive } = await import('./live.js').catch(() => {
      throw new Error('Modul Live tidak bisa dimuat. Restart server dan refresh halaman, atau pilih Setelah Stop.');
    });
    const current = { stream, audio };
    current.live = await openLive(stream, audio, {
      preview: setText,
      done: text => { release(current); complete(text.trim()); },
      error: message => { release(current); setText(''); show('error', message); },
    });
    begin(current, 'Live Smart sedang merekam · teks sementara');
    stream.getAudioTracks()[0].addEventListener('ended', () => current.live.cancel(), { once: true });
  } catch (error) {
    for (const track of stream?.getTracks() ?? []) track.stop();
    if (audio) void audio.close();
    show('error', micError(error, error.name === 'Error' ? error.message : 'Live Smart tidak bisa dimulai. Coba lagi.'));
  }
}

async function submit(blob) {
  if (!blob.size) return show('error', 'Rekaman kosong. Coba bicara sebelum menekan Stop.');
  try {
    const response = await fetch('/api/transcribe', { method: 'POST', body: blob });
    const result = await response.json();
    if (!response.ok) return show('error', result.error);
    complete(result.text);
  } catch {
    show('error', 'Tidak bisa terhubung ke server. Coba lagi.');
  }
}

async function startBatch() {
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
    return show('error', 'Mikrofon memerlukan localhost atau HTTPS dan browser yang mendukung perekaman.');
  }
  const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']
    .find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) return show('error', 'Format perekaman browser ini tidak didukung.');

  show('permission', permissionHint);
  let stream;
  try {
    stream = await requestMic(true);
    const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48_000 });
    const current = { stream, recorder, chunks: [], size: 0, send: false };
    recorder.ondataavailable = ({ data }) => {
      if (!data.size || session !== current) return;
      current.size += data.size;
      if (current.size > maxBytes) {
        if (recorder.state !== 'inactive') recorder.stop();
        release(current);
        show('error', 'Rekaman terlalu besar (maks. 8 MB). Coba rekam lebih singkat.');
      } else {
        current.chunks.push(data);
      }
    };
    recorder.onstop = () => {
      if (session !== current) return;
      release(current);
      if (!current.send) return show('error', 'Mikrofon terputus. Coba rekam lagi.');
      const mime = (recorder.mimeType || mimeType).split(';')[0];
      void submit(new Blob(current.chunks, { type: mime }));
    };
    recorder.onerror = () => {
      if (session !== current) return;
      release(current);
      show('error', 'Perekaman gagal. Periksa mikrofon dan coba lagi.');
    };
    recorder.start(1000);
    begin(current, 'Sedang merekam');
  } catch (error) {
    for (const track of stream?.getTracks() ?? []) track.stop();
    show('error', micError(error, 'Mikrofon tidak bisa dinyalakan. Coba lagi.'));
  }
}

function stop() {
  if (panel.dataset.state !== 'recording' || session.recorder?.state === 'inactive') return;
  clearInterval(session.timer);
  clearInterval(session.meter);
  drawLevel(resting, idleInk);
  show('processing', session.live ? 'Gemini Live sedang merapikan teks…' : 'Gemini sedang mengubah rekaman jadi teks…');
  if (session.live) session.live.stop();
  else {
    session.send = true;
    session.recorder.stop();
  }
}

model.addEventListener('change', event => {
  hint.textContent = event.target.value === 'live'
    ? 'Audio dikirim saat bicara. Teks dirapikan saat Stop.'
    : 'Rekaman baru dikirim ke Gemini setelah Stop.';
});

record.addEventListener('click', () => {
  if (session) stop();
  else if (model.querySelector(':checked').value === 'live') void startLive();
  else void startBatch();
});

copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(transcript.textContent);
    if (panel.dataset.state === 'done') status.textContent = 'Teks disalin.';
  } catch {
    if (panel.dataset.state === 'done') status.textContent = 'Tidak bisa menyalin otomatis. Pilih dan salin teks secara manual.';
  }
});

show('idle', '');
