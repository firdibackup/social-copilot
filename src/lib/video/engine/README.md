# Mesin video (cara pakai)

Kontrak: `../doc.ts`, `../render.ts`, `../timeline.ts`.

## Pratinjau di browser

```ts
import { VideoPlayer } from '@/lib/video/engine/browser/player'

const player = new VideoPlayer({
  canvas, doc,
  assets: { [assetId]: { url, kind: 'video' } }, // image | video | audio; untuk video pakai proxy 540p
  scale: 0.5,                                     // 0.5 = 540 x 960 untuk 9:16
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

- FFmpeg + ffprobe (build dengan libx264).
- Python venv berisi `edge-tts` (suara) dan `faster-whisper` (subtitle dari video unggahan).
- Akses internet ke Google Fonts saat render pertama (lalu disimpan di `VIDEO_FONT_DIR`).

| Env | Isi | Bawaan |
| --- | --- | --- |
| `FFMPEG_PATH`, `FFPROBE_PATH` | lokasi program (renderVideo memakai `input.ffmpeg`/`input.ffprobe`) | dari PATH |
| `EDGE_TTS_PYTHON` | Python yang punya edge-tts | `python3` |
| `WHISPER_PYTHON` | Python yang punya faster-whisper | `python3` |
| `VIDEO_FONT_DIR` | tempat simpan font unduhan | folder sementara sistem |
| `VIDEO_ENCODE_THREADS` | jumlah thread encoder | `2` |

## Tes

`npx vitest run src/lib/video/engine` (perlu FFmpeg; sekitar 2 menit).
