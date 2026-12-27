# Mesin video (cara pakai)

Kontrak: `../doc.ts`, `../render.ts`, `../timeline.ts`.

## Pratinjau di browser

```ts
import { VideoPlayer } from '@/lib/video/engine/browser/player'

const player = new VideoPlayer({
  canvas, doc,
  assets: { [assetId]: { url, kind: 'video' } }, // image | video | audio; untuk video pakai proxy 540p
  scale: 0.5,                                     // ukuran saat diputar (0.5 = 540 x 960 untuk 9:16); saat berhenti selalu penuh
  onTime, onState, onError,
})
player.play()          // panggil dari klik, kalau tidak browser menolak bunyi
player.pause()
player.seek(ms)
player.setDoc(doc, assets)
player.renderAt(ms)    // frame persis seperti hasil render
player.destroy()       // wajib saat halaman ditutup
```

URL berkas harus bisa dibaca lintas-asal (CORS) atau satu asal, supaya canvas bisa diekspor.

Fungsi murni (waktu, belah, trim, geser, urut, duplikat, snap, jadwal suara) diekspor dari `engine/index.ts`.

## Render di worker

`renderVideo` dari `engine/server.ts`, sesuai tipe `RenderVideo`. Jalankan satu render sekali.

Fungsi lain di berkas yang sama: `tts`, `transcribe`, `probe`, `normalizeVideo`, `makeProxy`, `normalizeImage`,
`normalizeAudio`, `makePoster`, `makeThumbnails`, `waveform`, `detectScenes`, `focusPoint`, `checkReelFile`,
`measureLoudness`.

## Yang harus ada di server

- FFmpeg + ffprobe (build dengan libx264). Pakai versi 7 atau lebih baru (diuji 8.1 statis); 6.x memakan RAM lebih banyak
  dan belum diuji.
- Python venv berisi `edge-tts` (suara) dan `faster-whisper` (subtitle dari video unggahan):
  `pip install edge-tts faster-whisper==1.2.1 "av<16"` (PyAV 16 ke atas belum tentu cocok; 19 sudah pasti gagal).
- Akses internet ke Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) saat sebuah huruf pertama kali dipakai,
  lalu disimpan di `VIDEO_FONT_DIR`. Isi env ini dengan folder tetap, supaya huruf besar tidak diunduh ulang sesudah
  server dinyalakan lagi.

| Env | Isi | Bawaan |
| --- | --- | --- |
| `FFMPEG_PATH`, `FFPROBE_PATH` | lokasi program (renderVideo memakai `input.ffmpeg`/`input.ffprobe`) | dari PATH |
| `EDGE_TTS_PYTHON` | Python yang punya edge-tts | `python3` |
| `WHISPER_PYTHON` | Python yang punya faster-whisper | `python3` |
| `VIDEO_FONT_DIR` | tempat simpan font unduhan | folder sementara sistem |
| `VIDEO_ENCODE_THREADS` | jumlah thread encoder | `2` |

## Emoji dan aksara lain

`scripts.ts` memilih huruf cadangan hanya bila teks atau subtitle memakainya; pratinjau dan render memakai keluarga
yang sama. Semuanya dari Google Fonts, keluarga Noto, lisensi SIL Open Font License 1.1 (bebas dipakai, juga untuk
jualan). Tidak ada berkas huruf di repo dan tidak ada yang perlu dipasang di server.

| Untuk | Keluarga | Unduhan pertama di server, kira-kira |
| --- | --- | --- |
| Emoji | Noto Color Emoji | 25 MB |
| Jepang, Mandarin, Korea | Noto Sans JP, SC, KR | 5 sampai 11 MB per bobot |
| Arab | Noto Sans Arabic | kecil |
| Lambang dan aksara Latin, Yunani, Kiril, Devanagari | Noto Sans, Noto Sans Symbols, Symbols 2 | kecil |

Di luar itu (misalnya Thai) editor memperingatkan sebelum render (`unsupportedCharacters`). `coverage.json` mencatat
huruf apa saja yang ada di tiap keluarga; buat ulang dengan `node src/lib/video/engine/node/make-coverage.mjs` bila
daftar keluarganya berubah.

## Unggahan video dan warna

Video harus keluar sebagai BT.709 dengan label lengkap, kalau tidak merah bisa bergeser antara pratinjau dan hasil.
`normalizeVideo` dan `makeProxy` sudah begitu. Kalau konversi dibuat sendiri, tambahkan di ujung filter:

```
scale=out_range=tv,format=yuv420p,colormatrix=bt601:bt709,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv
```

`colormatrix` hanya untuk sumber BT.601 (tag `bt470bg`/`smpte170m`, atau tanpa tag dengan tinggi di bawah 720);
untuk sumber BT.709 buang bagian itu (`matrixOf` di `node/media.ts`).

## Memori di server

- Terukur di worker (reel 30 detik): puncak 602 MB; tiga video sekaligus 764 MB. Batasi proses video sekitar 1 GB.
- Proyek dengan emoji, Arab, Jepang, Mandarin, dan Korea sekaligus: puncak 631 MB, lawan 511 MB untuk proyek yang sama
  tanpa huruf cadangan (diukur di Mac).
- `MALLOC_ARENA_MAX=2` pada proses Node menurunkannya sedikit (764 jadi 745 MB); FFmpeg sudah diberi otomatis.
- Subtitle: model `base` (bawaan) puncak sekitar 530 MB; `small` sampai 1 GB, jangan dipakai di server 3,7 GB.
  Jangan jalankan bersamaan dengan render.

## Tes

`npx vitest run src/lib/video/engine` (perlu FFmpeg; sekitar 2 menit).
