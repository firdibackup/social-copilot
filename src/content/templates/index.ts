import { designAssetIds, walkNodes, type DesignDoc } from '@/lib/design-doc'
import type { TemplateKind } from '@/lib/template-pick'
import { slotFill } from '@/lib/template-photos'
import kabarTerkini from './kabar-terkini.json'
import sorotMalam from './sorot-malam.json'
import labelTegas from './label-tegas.json'
import editorialSerif from './editorial-serif.json'
import kartuKaca from './kartu-kaca.json'
import kutipanTokoh from './kutipan-tokoh.json'
import angkaBicara from './angka-bicara.json'
import fotoBelah from './foto-belah.json'
import daftarRapi from './daftar-rapi.json'
import etalaseProduk from './etalase-produk.json'
import griyaHijau from './griya-hijau.json'
import siasatMerah from './siasat-merah.json'
import siasatMerahSampul from './siasat-merah-sampul.json'
import limeStudio from './lime-studio.json'
import kartuOtomasi from './kartu-otomasi.json'
import rumahTab from './rumah-tab.json'
import suryaBiru from './surya-biru.json'
import panggungAcara from './panggung-acara.json'
import kotakBelajar from './kotak-belajar.json'
import jurusJualan from './jurus-jualan.json'

/** AI-made demo photos (no real people or logos) in public/templates/demo, JPEG of at most 1080×1350. */
export const DEMO_PHOTOS = ['foto-aren', 'foto-biji', 'foto-botol', 'foto-cheers', 'foto-eskopi', 'foto-interior', 'foto-jendela', 'foto-kerja', 'foto-loyang', 'foto-oat', 'foto-pagi', 'foto-pemilik', 'foto-sangrai', 'foto-sarapan', 'foto-v60',
  'bukit-vila', 'ruang-santai', 'vila-bukit', 'avatar-1', 'ruang-kerja', 'lampu-meja', 'tim', 'kreator', 'potret-1', 'potret-2', 'potret-3', 'rumah-b', 'rumah-baterai', 'langit-atap', 'atap-panel', 'baterai-dinding', 'peserta', 'konstruksi', 'perancah', 'rangka', 'pengusaha', 'jaringan'] as const
/**
 * AI-made pictures without a background (PNG) for the slots with role 'cutout', in the same folder. The emoji-* files are
 * Microsoft's Fluent Emoji (MIT, LICENSE-fluentui-emoji.txt beside them).
 */
export const DEMO_CUTOUTS = ['jabat-tangan', 'rumah-modern', 'tangan-rumah', 'pulau-rumah', 'tangan-kunci', 'jalan-melingkar', 'pin-kota', 'pin-rumah', 'awan', 'deret-vila', 'tangan-tanda-tangan', 'saringan-tangan', 'siluet-jatuh', 'siluet-teropong', 'grafik-balok-bendera', 'kaca-pembesar-tangan', 'siluet-berdiri', 'siluet-merah-bingung', 'bayangan-pesawat', 'pesawat-kertas-putih', 'gajah-semut', 'corong-orang', 'panah-tembus-dinding', 'tangan-pesawat-merah', 'catur-raja-lime', 'laptop-batu', 'megafon-lime', 'ubin-grafik', 'ubin-hati', 'ubin-kirim', 'puzzle-lime', 'laptop-hp', 'orang-duduk-laptop', 'orang-menunjuk', 'orang-hoodie-hp', 'astronot-kursi', 'tangan-kubus', 'rumah-a', 'rumah-kolam', 'rumah-c', 'unit-a', 'unit-b', 'rumah-d', 'panel-uang', 'stopkontak-panel', 'panel-tiang', 'inverter', 'panel-tanaman', 'pembicara', 'gedung', 'siluet-pekerja', 'anak-berpikir', 'tumpukan-buku', 'bola-salju', 'anak-mengantuk', 'otak-lime', 'ikon-hati-3d', 'orang-pusing', 'emoji-thinking_face', 'emoji-face_with_peeking_eye', 'emoji-nerd_face', 'emoji-fire', 'kaca-pembesar-3d'] as const
export type DemoCutout = (typeof DEMO_CUTOUTS)[number]
export type DemoPhoto = (typeof DEMO_PHOTOS)[number] | DemoCutout
export const isDemoCutout = (value: unknown): value is DemoCutout => (DEMO_CUTOUTS as readonly unknown[]).includes(value)
export const demoPhotoUrl = (photo: DemoPhoto) => `/templates/demo/${photo}.${isDemoCutout(photo) ? 'png' : 'jpg'}`
export const isDemoPhoto = (value: unknown): value is DemoPhoto => (DEMO_PHOTOS as readonly unknown[]).includes(value) || isDemoCutout(value)

/**
 * Ready-made multi-page sets for the /template gallery. Each file is one DesignDoc (1–10 pages, 1080×1350) with no
 * assets: photo slots are shapes with role 'photo', pictures without a background shapes with role 'cutout' (they come
 * with the template and stay on filled posts). `photos` names the demo photo for each slot (by node id); the
 * gallery shows it and "Pakai template" stores it as the owner's image, so a set opens complete. Every page is copied
 * with fresh ids. Layouts follow common patterns (news card, glass card, quote, split photo); none copies a competitor.
 */
export interface TemplateSet {
  slug: string
  name: { id: string; en: string }
  description: { id: string; en: string }
  /** What the set is for, its best use first; the pickers filter by it. */
  kinds: readonly TemplateKind[]
  /** The line of business it is drawn for, shown before its kinds; absent for sets any business can use. */
  field?: { id: string; en: string }
  doc: DesignDoc
  photos: Readonly<Record<string, DemoPhoto>>
}

export const TEMPLATE_SETS: readonly TemplateSet[] = [
  { slug: 'kabar-terkini', kinds: ['berita'], doc: kabarTerkini as DesignDoc,
    photos: { '89dfb89a-d2d5-4da0-a1c0-ac7e24a2c886': 'foto-jendela', '0a21001d-8e77-4fa1-82a1-6f46e9b04f32': 'foto-aren', 'def6c040-7cb2-4d31-845f-6b016bb8458b': 'foto-pagi' },
    name: { id: 'Kabar terkini', en: 'Latest news' },
    description: { id: 'Foto memudar ke latar, label kategori dan kartu judul putih. Cocok untuk info dan pengumuman.', en: 'Photo fading into the background with a tag and a white headline card. For news and announcements.' } },
  { slug: 'sorot-malam', kinds: ['berita', 'cerita'], doc: sorotMalam as DesignDoc,
    photos: { '5810692e-87a8-4e6e-b9df-e8b209ca1a13': 'foto-biji', '31d79ecf-8150-4d0e-9120-cc7f31e51a49': 'foto-sangrai', 'b1d53a0e-6c1f-4d0b-9f0c-5a7c2f6e8d14': 'foto-v60' },
    name: { id: 'Sorot malam', en: 'Night spotlight' },
    description: { id: 'Foto penuh bernuansa gelap dengan aksen amber dan judul serif. Kesan sinematik untuk cerita.', en: 'Full dark photo with amber accents and a serif headline. Cinematic, for stories.' } },
  { slug: 'label-tegas', kinds: ['promo'], doc: labelTegas as DesignDoc,
    photos: { 'fff6e836-1006-4226-b294-86711edc76fc': 'foto-eskopi', '0cfb68d5-ea1e-40b8-a423-4e96e3ac986f': 'foto-loyang', '7756c106-938b-44e9-8084-f2cf05ad0594': 'foto-cheers' },
    name: { id: 'Label tegas', en: 'Bold label' },
    description: { id: 'Foto penuh dengan label oranye yang tegas. Cocok untuk promo dan pengumuman cepat.', en: 'Full photo with bold orange labels. Made for promos and quick announcements.' } },
  { slug: 'editorial-serif', kinds: ['cerita', 'kutipan'], doc: editorialSerif as DesignDoc,
    photos: { 'acc079ff-9e28-4992-836c-28e8774b92c2': 'foto-sarapan' },
    name: { id: 'Editorial serif', en: 'Editorial serif' },
    description: { id: 'Gaya majalah: serif elegan, banyak ruang putih, satu foto yang memudar.', en: 'Magazine style: elegant serif, generous white space and one fading photo.' } },
  { slug: 'kartu-kaca', kinds: ['tips', 'data'], doc: kartuKaca as DesignDoc,
    photos: { '7dbd6ca1-5e5d-4e63-a465-d8717c17b99c': 'foto-interior', 'e5b75547-c3d6-4326-96ed-a10a4e2c7d16': 'foto-kerja', '95bdb2de-f85c-4c83-93f6-f94cee63b893': 'foto-interior', '73ae4c94-e855-499b-b064-0888157a114a': 'foto-pagi', '57cafa07-8aae-48e4-803c-9f529852e9eb': 'foto-interior' },
    name: { id: 'Kartu kaca', en: 'Glass card' },
    description: { id: 'Latar foto yang di-blur dengan kartu kaca buram di atasnya. Lembut dan modern.', en: 'Blurred photo background with a frosted glass card on top. Soft and modern.' } },
  { slug: 'kutipan-tokoh', kinds: ['kutipan'], doc: kutipanTokoh as DesignDoc,
    photos: { 'e73bc4ac-fcac-429b-8169-a416de326d94': 'foto-pemilik' },
    name: { id: 'Kutipan tokoh', en: 'Featured quote' },
    description: { id: 'Kutipan besar bernuansa terakota, nama dan foto kecil. Untuk testimoni asli atau kata pemilik.', en: 'Large terracotta quote with a name and small photo. For real testimonials or owner words.' } },
  { slug: 'angka-bicara', kinds: ['data'], doc: angkaBicara as DesignDoc,
    photos: {},
    name: { id: 'Angka bicara', en: 'Numbers talk' },
    description: { id: 'Angka besar sebagai pusat perhatian, tanpa foto. Untuk data, hasil, dan pencapaian.', en: 'One big number as the focal point, no photo. For data, results and milestones.' } },
  { slug: 'foto-belah', kinds: ['tips', 'cerita'], doc: fotoBelah as DesignDoc,
    photos: { 'ef6d0dec-738c-444f-8a96-b595017c5bf1': 'foto-jendela', 'eff54d52-4322-4600-ae9e-8a1e464803a2': 'foto-oat', 'e0f3aa7b-34f4-4d5e-a67f-1a5ce0e37e71': 'foto-pemilik' },
    name: { id: 'Foto belah', en: 'Split photo' },
    description: { id: 'Halaman dibelah foto dan teks, krem dan hijau zaitun. Rapi untuk panduan langkah demi langkah.', en: 'Page split between photo and text in cream and olive. Tidy for step-by-step guides.' } },
  { slug: 'daftar-rapi', kinds: ['tips'], doc: daftarRapi as DesignDoc,
    photos: { 'a6de35ae-42a4-4d1a-9c2c-22e1870c9d45': 'foto-v60' },
    name: { id: 'Daftar rapi', en: 'Neat list' },
    description: { id: 'Hitam-putih dengan satu aksen biru, nomor langkah besar. Cepat dipakai untuk tips dan checklist.', en: 'Black and white with one blue accent and big step numbers. Quick for tips and checklists.' } },
  { slug: 'etalase-produk', kinds: ['promo'], doc: etalaseProduk as DesignDoc,
    photos: { '745f1b34-e84c-43f3-a7e4-3b7daf99c3ac': 'foto-botol', '017fe698-6045-417c-91b9-0a61aa45c285': 'foto-aren' },
    name: { id: 'Etalase produk', en: 'Product showcase' },
    description: { id: 'Foto produk memudar ke kuning hangat, lencana harga oranye, penutup ajakan pesan.', en: 'Product photo fading into warm yellow, an orange price badge and an order close.' } },
  { slug: 'griya-hijau', kinds: ['promo'], field: { id: 'Properti', en: 'Property' }, doc: griyaHijau as DesignDoc,
    photos: { '496ba692-1356-4ba8-88a1-0a234fb953c2': 'bukit-vila', '2d490856-07ba-40fd-b7cf-e711a0ad3d3c': 'jabat-tangan', '6c2f0d5d-0abe-45dd-9f54-c5eba5e10cff': 'rumah-modern', 'a1cf036a-77c8-428b-a620-d12ee7614fb6': 'tangan-rumah', 'c9390a23-4362-4c1a-bc20-3d81029b9e71': 'pulau-rumah', 'd6540772-c135-49c7-9238-4cb9281189f0': 'ruang-santai', 'fb714fe7-3aa3-40b5-be12-57da9bd0e446': 'tangan-kunci', 'ba97ca8f-8a49-4605-994f-45d9d1167561': 'vila-bukit', '67b97c6c-9855-465a-8818-2ba8839f4c6c': 'jalan-melingkar', '32f4e70b-68e3-4f2e-acec-0cf3d86406b5': 'pin-kota', '52a982ab-c035-4cac-987e-8c472d66bc95': 'pin-rumah', 'c872c2ce-1f5c-46a2-9707-b930f01cd9ca': 'awan', '83ccb5df-312f-4f30-be03-3e59a7ffa393': 'awan', '47a681dd-175c-4a53-9d4d-f38b11ce35db': 'deret-vila', '875ab45d-e75b-4357-9ced-0fb32bf9c8b6': 'tangan-tanda-tangan' },
    name: { id: 'Griya hijau', en: 'Green home' },
    description: { id: 'Hijau dan putih dengan rumah, tangan, dan kunci tanpa latar. Untuk agen properti dan jasa jual beli rumah.', en: 'Green and white with cutout homes, hands and keys. For property agents and home sales.' } },
  { slug: 'siasat-merah', kinds: ['tips'], field: { id: 'Edukasi marketing', en: 'Marketing lessons' }, doc: siasatMerah as DesignDoc,
    photos: { '3c894411-91f0-447b-80e5-cb23b3fb8516': 'saringan-tangan', 'd9c146eb-7f84-43da-9043-56d56f88aa52': 'siluet-jatuh', 'c2613463-df9b-4255-abec-bcea13acaf3b': 'siluet-teropong', '770605fe-2fe4-4f98-9f8e-5a11ae495ace': 'grafik-balok-bendera', '31898f84-ea9b-45e6-b95c-6b2c24ca2614': 'kaca-pembesar-tangan', 'c66a82cc-848f-4087-9d07-7c800f648e02': 'siluet-berdiri', 'c1b5824f-42bb-48a9-9b0a-268dcae07bfb': 'siluet-berdiri', 'a0e81454-4d47-41d6-87ad-664b587f8173': 'siluet-berdiri', '441304ae-ebd4-4983-9996-24d67f8ecca4': 'siluet-merah-bingung', 'efe9115f-1e0f-4c39-8d93-486c65ec9d49': 'bayangan-pesawat', '91507525-3210-4547-ab8c-49290ec22015': 'pesawat-kertas-putih', '9cfaa09b-b0e3-40bb-8360-c266a5f0636f': 'gajah-semut', '3fa440d3-1f72-4792-9f5c-32795c469730': 'corong-orang', 'c6b84fee-c836-4d37-81c5-ac43a4f5a7d0': 'panah-tembus-dinding' },
    name: { id: 'Siasat merah', en: 'Red strategy' },
    description: { id: 'Merah dan krem dengan siluet, aksen tulisan tangan, dan tombol geser. Untuk edukasi marketing yang dibaca berurutan.', en: 'Red and cream with silhouettes, script accents and a swipe button. For step-by-step marketing lessons.' } },
  { slug: 'siasat-merah-sampul', kinds: ['tips'], field: { id: 'Edukasi marketing', en: 'Marketing lessons' }, doc: siasatMerahSampul as DesignDoc,
    photos: { '41c9cf2a-6c6b-4d38-9fee-a1787cc84b64': 'tangan-pesawat-merah' },
    name: { id: 'Sampul merah', en: 'Red cover' },
    description: { id: 'Satu sampul krem dengan tangan dan pesawat kertas merah. Pasangan Siasat merah, untuk membuka carousel edukasi.', en: 'One cream cover with a hand and a red paper plane. Pairs with Red strategy, to open a lesson carousel.' } },
  { slug: 'lime-studio', kinds: ['promo'], field: { id: 'Agensi & jasa kreatif', en: 'Agency & creative' }, doc: limeStudio as DesignDoc,
    photos: { '2190aa96-e900-44fb-b654-a8aadcbfe6d5': 'catur-raja-lime', 'd7bc3736-4140-4134-b5fc-9657417b8b31': 'laptop-batu', '2186048b-ab36-41ec-a21f-53c915374027': 'megafon-lime', '772c4a2d-1afd-446b-a3bb-f82bfc4c3c79': 'ubin-grafik', 'f0e06ca7-f29f-44e8-9ede-8ffa755d07eb': 'ubin-hati', '0d4d20c9-8db7-4a89-ac07-c4f81dfc3eac': 'ubin-kirim', 'ff97eb1f-ba6d-453a-a686-c9eaebf604e0': 'puzzle-lime', '935f435c-044a-4030-8cea-9e9ddd28cebc': 'laptop-hp', 'b1ca65b7-b223-4ce0-bb8b-f3604f61b251': 'orang-duduk-laptop', 'f2d41d98-ba17-4746-b1cd-a6553cf2172a': 'orang-menunjuk', 'cd9b9439-322a-4261-b8ef-499fea37501c': 'orang-hoodie-hp', 'c43dbce8-21bb-4b15-90f9-3b22514120c8': 'astronot-kursi' },
    name: { id: 'Lime studio', en: 'Lime studio' },
    description: { id: 'Hitam dan krem dengan aksen lime, judul tinggi tebal, dan objek 3D. Untuk agensi dan jasa kreatif.', en: 'Black and cream with lime accents, tall bold headlines and 3D objects. For agencies and creative services.' } },
  { slug: 'kartu-otomasi', kinds: ['promo'], field: { id: 'Aplikasi & layanan digital', en: 'Apps & digital services' }, doc: kartuOtomasi as DesignDoc,
    photos: { '2f467662-3137-4f66-baa5-6a80a7a45fb6': 'tangan-kubus', 'd75de9b9-4b81-4f67-b2cf-be4b9a5e48f9': 'avatar-1', '644cc60f-c9c2-4b61-aaf5-9bb0f3ed70ab': 'ruang-kerja', '512507ba-57ea-4b31-827e-178760db2b2b': 'lampu-meja', '6fa0a9f0-1f1b-4c31-96b0-372eef728419': 'avatar-1', '6983c2be-f34e-49ad-b949-09450d2049aa': 'tim', 'ad0898e0-29c1-47e5-822e-4cab57eb418c': 'tim', '64d091b7-cddb-4876-a41f-53137ce19cee': 'kreator', '9a69521b-dee3-403d-988a-66fad0653598': 'potret-1', '6fa48c41-b4b3-470b-a489-46e04dc62233': 'potret-2', 'cf10aadc-9f5d-4f14-89ba-e4caaf0a7f0b': 'potret-3' },
    name: { id: 'Kartu otomasi', en: 'Automation cards' },
    description: { id: 'Kartu gaya tampilan aplikasi dengan foto dan potongan antarmuka. Untuk aplikasi dan layanan digital.', en: 'App-style cards with photos and interface pieces. For apps and digital services.' } },
  { slug: 'rumah-tab', kinds: ['promo'], field: { id: 'Properti', en: 'Property' }, doc: rumahTab as DesignDoc,
    photos: { '21207f0c-97b9-423c-9ae4-639797ea3e14': 'rumah-a', 'ffa61716-480e-4d53-9a29-2208a85452b7': 'rumah-b', 'b7e0f407-a886-483e-8e38-fa2571db17e5': 'rumah-kolam', '18fa954e-4972-4c34-84c6-f9aeb47fdd54': 'rumah-c', '0527a2a2-85a1-4ddd-ac05-7ec9596c102f': 'unit-a', 'c973ced6-cca9-4e78-b062-5aaf9f3e697b': 'unit-b', 'f890fb37-6891-4edc-be79-93a2e132323e': 'rumah-d' },
    name: { id: 'Rumah tab', en: 'House folder' },
    description: { id: 'Panel biru berbentuk map dengan rumah besar dan tombol oranye. Untuk jual dan sewa unit.', en: 'Blue folder-shaped panels with large homes and orange buttons. For selling and renting units.' } },
  { slug: 'surya-biru', kinds: ['promo'], field: { id: 'Produk teknis', en: 'Technical products' }, doc: suryaBiru as DesignDoc,
    photos: { 'd7ea1c90-b4e8-4b0c-a0fa-43328fe99b48': 'rumah-baterai', 'ef4eb15a-1c4b-406e-b345-9a1fa35888d4': 'panel-uang', 'ead04a2b-b744-4461-a40f-2db350185f04': 'langit-atap', '37688419-7f71-47fb-ace4-3ccf00bfc9c3': 'stopkontak-panel', '10176770-0f44-4a88-95cd-3ca988e864e5': 'panel-tiang', '9b47d373-d8e4-4d09-9f91-260eeda26f43': 'atap-panel', 'ac0413fc-26fe-454d-ad57-752951f40d0b': 'inverter', '10a7d21f-05fb-42e6-9113-3033558fec2f': 'baterai-dinding', '3033f109-5fa0-4290-8f18-9ac0b6dcfe7b': 'panel-tanaman' },
    name: { id: 'Surya biru', en: 'Solar blue' },
    description: { id: 'Biru terang dengan panel surya, lencana ajakan, dan judul miring. Untuk produk energi dan teknis.', en: 'Bright blue with solar panels, action badges and italic headlines. For energy and technical products.' } },
  { slug: 'panggung-acara', kinds: ['promo', 'berita'], field: { id: 'Acara', en: 'Events' }, doc: panggungAcara as DesignDoc,
    photos: { 'd489c0fd-4278-4a01-9cbb-abc2fdeb1087': 'peserta', '9f1e50fc-f772-4584-99ca-f556640882ea': 'konstruksi', 'b5427b5b-6940-48ef-8207-1e9565202f3f': 'perancah', '7ae04577-f68b-450a-8586-50cd65d1d0ef': 'rangka', '4f358285-2060-45dc-8919-1eee1ada8ffb': 'pembicara', '9d7c864c-4178-447f-9dbd-6172aefa3bd1': 'pengusaha', '0c118f89-3be5-41be-b355-dfe011dd6794': 'gedung', '3746ad3d-64cc-4bb2-83cb-b9696eae41ab': 'siluet-pekerja', 'b1b7ebef-a212-4d94-8dcf-ad58cc099113': 'jaringan' },
    name: { id: 'Panggung acara', en: 'Event stage' },
    description: { id: 'Foto, pembicara, dan jadwal dalam satu gaya. Untuk konferensi, seminar, dan pameran.', en: 'Photos, speakers and schedule in one style. For conferences, seminars and expos.' } },
  { slug: 'kotak-belajar', kinds: ['tips'], field: { id: 'Edukasi & les', en: 'Education & tutoring' }, doc: kotakBelajar as DesignDoc,
    photos: { '6ed4f603-02db-4b6c-9dc5-2260f17c3835': 'anak-berpikir', 'c1b1014f-0362-4f90-88c1-a73e8d0e4984': 'tumpukan-buku', '1fec0dd5-944c-4db4-8f13-2e6be137a327': 'bola-salju', 'dca5e622-33a0-4278-a9df-9fdfc2247393': 'anak-mengantuk', '3c6004a7-bc23-4ecf-9eb1-024eaaa2c30b': 'otak-lime', 'e706078b-8668-489f-85e2-ef0c4a8e3bf7': 'ikon-hati-3d' },
    name: { id: 'Kotak belajar', en: 'Study grid' },
    description: { id: 'Kertas kotak, ungu, dan stabilo lime dengan anak belajar. Untuk les, kursus, dan sekolah.', en: 'Grid paper, violet and lime highlights with students. For tutoring, courses and schools.' } },
  { slug: 'jurus-jualan', kinds: ['tips'], field: { id: 'Tips penjualan', en: 'Sales tips' }, doc: jurusJualan as DesignDoc,
    photos: { '5245e8da-fa55-430a-9798-c5a99d8f0d64': 'orang-pusing', '46bf3e64-cf2a-4de2-8172-4dc1354913aa': 'emoji-thinking_face', '8d0046b6-cefe-4e16-9158-5d445070a7ce': 'emoji-face_with_peeking_eye', '3baf22d5-154b-4afc-911c-51e1df35d8f9': 'emoji-nerd_face', '3f677f70-abee-482b-b684-a2878063741a': 'emoji-fire', '006ef9ab-018c-4797-b25d-25a19af7c8a5': 'kaca-pembesar-3d' },
    name: { id: 'Jurus jualan', en: 'Sales moves' },
    description: { id: 'Biru tegas dengan judul dalam kotak, penanda kemajuan, dan daftar. Untuk tips jualan langkah demi langkah.', en: 'Bold blue with boxed headlines, a progress bar and lists. For step-by-step sales tips.' } },
]

export const templateSet = (slug: string) => TEMPLATE_SETS.find(set => set.slug === slug) ?? null

let textRoles: Map<string, string> | null = null
/** The role (judul, isi, subjudul, lainnya…) of a text box of any set by its id, which its slide layers keep; null for others. */
export function templateTextRole(id: string): string | null {
  textRoles ??= new Map(TEMPLATE_SETS.flatMap(set => set.doc.pages.flatMap(page => walkNodes(page.children)))
    .flatMap(node => node.type === 'text' && typeof node.data?.carousely?.role === 'string' ? [[node.id, node.data.carousely.role] as const] : []))
  return textRoles.get(id) ?? null
}

/** The demo photos a set uses, each once. */
export const setPhotos = (set: TemplateSet): DemoPhoto[] => [...new Set(Object.values(set.photos))]

/**
 * A copy of the set's document with each mapped photo slot filled by `assetOf(photo)`. Only the fill changes, so the
 * slot keeps its role, size and effects (a fade stays a fade), exactly as when the owner drops an image on it.
 */
export function withPhotos(set: TemplateSet, assetOf: (photo: DemoPhoto) => string): DesignDoc {
  const doc = structuredClone(set.doc)
  for (const node of doc.pages.flatMap(page => walkNodes(page.children))) {
    const photo = set.photos[node.id]
    if (photo && node.type === 'shape') node.fill = slotFill(node, assetOf(photo))
  }
  doc.assets = designAssetIds(doc).map(id => ({ id, kind: 'image' }))
  return doc
}
