

<p align="center">
    <img src="public\favicon.svg" width="25%">
</p>

## Simple STT

Local web app untuk merekam suara dan mengubahnya menjadi teks dengan Gemini.

- **Live Smart** — `gemini-transcribe-live-1` menampilkan teks sementara saat kamu bicara dan merapikannya setelah **Stop**.
- **Verbatim** — `gemini-transcribe-1` memproses rekaman setelah kamu menekan **Stop**.

## Setup

Node.js 22+, npm, browser dengan akses mikrofon, dan [API key Google AI Studio](https://aistudio.google.com/apikey).

1. Jalankan `npm ci`.
2. Copy `.env.example` ke `.env` kalau belum ada (PowerShell: `Copy-Item .env.example .env`; Bash: `cp .env.example .env`). Isi `GEMINI_API_KEY` di `.env` dengan API key kamu.
3. Jalankan `npm start`, lalu buka [http://127.0.0.1:3000](http://127.0.0.1:3000). Untuk port lain, ubah `PORT` di `.env`.
4. Pilih mode, klik **Mulai rekam**, dan izinkan mikrofon. Tekan **Stop** saat selesai, lalu klik **Salin teks**.

Aplikasi tidak menyimpan audio ke disk, tetapi mengirimkannya ke Gemini sesuai mode yang digunakan.

## Stuff

- `public/` — antarmuka, favicon, dan kode perekam browser.
- `public/assets/` — ilustrasi, tekstur, font, dan lisensi font.
- `server.js` dan `live-server.js` — server lokal dan koneksi ke Gemini.
- `npm run check` — cek sintaks JavaScript.
- `npm run art` — buat ulang ilustrasi dan tekstur dari `art/print.js`. Tidak diperlukan untuk menjalankan aplikasi.
