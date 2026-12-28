const panel = document.querySelector('.recorder');
const record = document.querySelector('#record');
const label = document.querySelector('#record-label');
const elapsed = document.querySelector('#elapsed');
const status = document.querySelector('#status');
const transcript = document.querySelector('#transcript');
const copy = document.querySelector('#copy');
const model = document.querySelector('#model');
const hint = document.querySelector('#model-hint');
const saveAudio = document.querySelector('#save-audio');
const discardAudio = document.querySelector('#discard-audio');
const audioActions = document.querySelector('#audio-actions');
const loadAudio = document.querySelector('#load-audio');
const audioFile = document.querySelector('#audio-file');
const audioFormats = new Map([
  ['webm', 'audio/webm'], ['ogg', 'audio/ogg'], ['m4a', 'audio/mp4'], ['mp4', 'audio/mp4'],
]);
const maxBytes = 8 * 1024 * 1024;
const emptyText = 'Teks akan muncul di sini.';
let session;
let pendingAudio;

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

function updateAudioPicker() {
  loadAudio.hidden = model.disabled || model.querySelector(':checked').value !== 'batch';
}

function show(state, message) {
  panel.dataset.state = state;
  record.disabled = ['permission', 'connecting', 'finishing', 'processing'].includes(state);
  model.disabled = record.disabled || state === 'recording' || Boolean(pendingAudio);
  record.toggleAttribute('data-audio', Boolean(pendingAudio));
  audioActions.hidden = !pendingAudio;
  discardAudio.disabled = record.disabled;
  updateAudioPicker();
  label.textContent = state === 'recording' ? 'Stop'
    : state === 'processing' ? 'Memproses…'
    : state === 'finishing' ? 'Menyiapkan audio…'
    : state === 'permission' ? 'Menunggu mikrofon…'
    : state === 'connecting' ? 'Menyambungkan…'
    : pendingAudio ? (state === 'error' ? 'Coba kirim lagi' : 'Transkripsikan')
    : 'Mulai rekam';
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

function prepareAudio(blob, filename) {
  if (!blob.size) return show('error', 'Audio kosong.');
  if (blob.size > maxBytes) return show('error', 'Ukuran audio melebihi batas 8 MB.');
  pendingAudio = blob;
  saveAudio.href = URL.createObjectURL(blob);
  saveAudio.download = filename;
  setText('');
  copy.disabled = true;
  show('ready', 'Audio belum dikirim. Simpan salinannya sebelum menutup atau memuat ulang tab.');
  if (document.activeElement === document.body) record.focus();
}

function clearAudio() {
  URL.revokeObjectURL(saveAudio.href);
  saveAudio.removeAttribute('href');
  pendingAudio = undefined;
}

async function submit() {
  show('processing', 'Gemini sedang mengubah audio jadi teks…');
  let message;
  try {
    const response = await fetch('/api/transcribe', { method: 'POST', body: pendingAudio });
    const result = await response.json().catch(() => null);
    const text = typeof result?.text === 'string' ? result.text.trim() : null;
    if (!response.ok) {
      message = result?.error || 'Server gagal memproses audio.';
    } else if (text === null) {
      message = 'Respons server tidak valid.';
    } else if (text) {
      clearAudio();
      return complete(text);
    } else {
      message = 'Tidak ada teks yang dihasilkan.';
    }
  } catch {
    message = 'Tidak bisa terhubung ke server.';
  }
  show('error', `${message} Audio masih tersedia di tab ini.`);
  if (document.activeElement === document.body) record.focus();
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
    const current = { stream, recorder, chunks: [], size: 0, stopped: false };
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
      if (!current.stopped) return show('error', 'Mikrofon terputus. Coba rekam lagi.');
      const mime = (recorder.mimeType || mimeType).split(';')[0];
      const extension = mime === 'audio/mp4' ? 'm4a' : mime.split('/')[1];
      const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-');
      prepareAudio(new Blob(current.chunks, { type: mime }), `rekaman-${stamp}.${extension}`);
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
  if (session.live) {
    show('processing', 'Gemini Live sedang merapikan teks…');
    session.live.stop();
  } else {
    show('finishing', 'Menyiapkan rekaman…');
    session.stopped = true;
    session.recorder.stop();
  }
}

model.addEventListener('change', event => {
  hint.textContent = event.target.value === 'live'
    ? 'Audio dikirim saat bicara. Teks dirapikan saat Stop.'
    : 'Simpan audio atau kirim ke Gemini setelah Stop.';
  updateAudioPicker();
});

record.addEventListener('click', () => {
  if (session) stop();
  else if (pendingAudio) void submit();
  else if (model.querySelector(':checked').value === 'live') void startLive();
  else void startBatch();
});

loadAudio.addEventListener('click', () => audioFile.click());
audioFile.addEventListener('change', () => {
  const file = audioFile.files[0];
  audioFile.value = '';
  if (!file) return;
  const mime = audioFormats.get(file.name.split('.').at(-1).toLowerCase());
  if (!mime) return show('error', 'Pilih file WebM, Ogg, M4A, atau MP4.');
  elapsed.textContent = '00:00';
  prepareAudio(file.type === mime ? file : file.slice(0, file.size, mime), file.name);
});

discardAudio.addEventListener('click', () => {
  if (!window.confirm('Buang audio dari tab ini? File yang sudah diunduh tidak ikut terhapus.')) return;
  clearAudio();
  elapsed.textContent = '00:00';
  show('idle', 'Audio dibuang.');
  record.focus();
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
