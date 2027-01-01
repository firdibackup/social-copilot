// Dibuat oleh impor set 4 dari Shared/carousely/desain/template-set-4 (Design Agent, 1 Jan 2027). Jangan diedit tangan: jalankan ulang impornya.
import type { DesignDoc } from '@/lib/design-doc'
import kotakKuning from './kotak-kuning.json'
import garisJingga from './garis-jingga.json'
import pitaHijau from './pita-hijau.json'

/** AI-made demo photos of set 4 (fictional people, no logos or text), JPEG in public/templates/demo. */
export const SET_4_PHOTOS = ["kotak-kuning-malam", "kotak-kuning-atap", "kotak-kuning-baterai", "kotak-kuning-inverter", "kotak-kuning-stopkontak", "kotak-kuning-keluarga", "kotak-kuning-panel", "kotak-kuning-rumah", "garis-jingga-proyek", "garis-jingga-rangka", "garis-jingga-vila", "garis-jingga-unit-a", "garis-jingga-unit-b", "garis-jingga-mandor", "garis-jingga-perancah", "garis-jingga-kolam", "pita-hijau-teras", "pita-hijau-barista", "pita-hijau-etalase", "pita-hijau-baristawati", "pita-hijau-cheers", "pita-hijau-hp"] as const

/** Set 4: how-to carousels whose headline marks its last line. */
export const SET_4 = [
  { slug: 'kotak-kuning', kinds: ["tips"], doc: kotakKuning as DesignDoc,
    photos: {"06640456-1712-4a95-b548-9bf384c004bd": "kotak-kuning-malam", "1b7b6f60-3f72-440b-a14f-9d60631810f1": "kotak-kuning-atap", "1e3a0773-57f2-4371-9c85-d1c742c79507": "kotak-kuning-baterai", "ab8320b8-b2c1-4b43-a797-4056218dfa10": "kotak-kuning-inverter", "d271ce87-137e-454b-ac40-6a23b2b95b8e": "kotak-kuning-stopkontak", "b77845b5-690d-4ab9-81d7-146d59fc914a": "kotak-kuning-keluarga", "bad93fde-3c2e-44e4-8892-b62b6df87007": "kotak-kuning-panel", "4461b015-1bec-4fae-be7c-32ded46503c3": "kotak-kuning-rumah"},
    fit: {"5": "\\n|\\b(daftar|syarat|checklist|must[- ]haves?)\\b|\\b(dua|tiga|empat|lima|enam|tujuh|\\d+|two|three|four|five|six|seven) (hal|cara|poin|langkah|tips|alat|barang|berkas|things|ways|steps|points|tools)\\b"},
    name: {"id": "Kotak kuning", "en": "Yellow block"},
    description: {"id": "Navy dengan foto penuh dan kata kunci di kotak kuning. Tegas untuk edukasi teknis, jasa, dan alat.", "en": "Navy with full photos and the key words on a yellow block. Bold, for technical tips, services and tools."} },
  { slug: 'garis-jingga', kinds: ["tips", "cerita"], doc: garisJingga as DesignDoc,
    photos: {"944c2b9f-f245-4242-84bd-35bc83751206": "garis-jingga-proyek", "f8753109-3246-4792-9d96-b94c79adccbb": "garis-jingga-rangka", "51a574e8-67bd-4dab-a49c-6ab5d13b9de1": "garis-jingga-vila", "62e020f9-a0d2-46fd-9904-930dc18682b5": "garis-jingga-unit-a", "98b00600-b4fd-46bb-8cd9-b3272a4ac7c1": "garis-jingga-unit-b", "ba5cde9a-ffda-4cc6-9166-c996ef2d6252": "garis-jingga-mandor", "c0165dc9-abd2-4ea7-8c70-4210e30e5b90": "garis-jingga-perancah", "f9024bf8-b8d1-4c3e-909e-68ce504aad76": "garis-jingga-kolam"},
    fit: {"5": "\\n|\\b(daftar|syarat|checklist|must[- ]haves?)\\b|\\b(dua|tiga|empat|lima|enam|tujuh|\\d+|two|three|four|five|six|seven) (hal|cara|poin|langkah|tips|alat|barang|berkas|things|ways|steps|points|tools)\\b"},
    name: {"id": "Garis jingga", "en": "Orange underline"},
    description: {"id": "Putih bergaya majalah dengan garis jingga di bawah kata kunci. Untuk panduan, properti, dan proyek.", "en": "White magazine style with an orange line under the key words. For guides, property and projects."} },
  { slug: 'pita-hijau', kinds: ["cerita", "tips"], doc: pitaHijau as DesignDoc,
    photos: {"5d959bc0-ef0f-4328-b028-3bce508e51ff": "pita-hijau-teras", "3a879f8d-a11e-4849-85f8-264dd5b704c0": "pita-hijau-barista", "dffc1474-af33-4385-9f0f-9bf9086958e8": "pita-hijau-etalase", "aa1608ba-b08a-4825-ba18-d1d3216fbb1c": "foto-biji", "f4ad4810-798c-462d-b9b0-10379ef96ede": "foto-sangrai", "e17b7c37-887b-4b75-b2ab-1e538fc65609": "pita-hijau-baristawati", "2605d7b7-e9b6-4125-be09-c573b66384ca": "foto-loyang", "f581f960-50ec-4142-9d90-73901762b336": "pita-hijau-cheers"},
    fit: {"5": "\\n|\\b(daftar|syarat|checklist|must[- ]haves?)\\b|\\b(dua|tiga|empat|lima|enam|tujuh|\\d+|two|three|four|five|six|seven) (hal|cara|poin|langkah|tips|alat|barang|berkas|things|ways|steps|points|tools)\\b"},
    spare: ["pita-hijau-hp"],
    name: {"id": "Pita hijau", "en": "Green ribbon"},
    description: {"id": "Hijau tua dan krem dengan pita lime di kata kunci. Hangat untuk cerita usaha, kuliner, dan kafe.", "en": "Deep green and cream with a lime ribbon on the key words. Warm, for business stories, food and cafes."} },
] as const
