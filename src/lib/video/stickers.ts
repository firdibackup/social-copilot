/**
 * Stickers for the Text panel: an emoji is a text of one character, a shape is an `icon` of `engine/icons.ts`. The choice
 * and the colours come from CanCut 0.5.2 (src/ui/cards.rs), MIT License, Copyright (c) 2026 Vexana Digital; the notice is
 * in engine/fx/LICENSE-CANCUT.txt. The shapes are Phosphor icons (engine/fx/LICENSE-PHOSPHOR.txt).
 */
import type { IconId } from './engine/icons'
import type { Words } from './presets'

export type Sticker = { name: Words; emoji: string } | { name: Words; icon: IconId; color: string }

const emoji = (glyph: string, id: string, en: string): Sticker => ({ name: { id, en }, emoji: glyph })
const shape = (icon: IconId, color: string, id: string, en: string): Sticker => ({ name: { id, en }, icon, color })

export const STICKER_GROUPS = [
  { id: 'faces', stickers: [
    emoji('😂', 'Tertawa', 'Laughing'),
    emoji('😊', 'Senyum', 'Smiling'),
    emoji('😍', 'Mata cinta', 'Heart eyes'),
    emoji('😎', 'Keren', 'Cool'),
    emoji('😱', 'Kaget', 'Shocked'),
    emoji('😭', 'Menangis', 'Crying'),
    emoji('😡', 'Marah', 'Angry'),
    emoji('🤔', 'Berpikir', 'Thinking'),
    emoji('🥳', 'Pesta', 'Party'),
    emoji('😴', 'Mengantuk', 'Sleepy'),
    emoji('😳', 'Malu', 'Shy'),
    emoji('💀', 'Tengkorak', 'Skull'),
  ] },
  { id: 'hands', stickers: [
    emoji('👍', 'Jempol', 'Thumbs up'),
    emoji('👏', 'Tepuk tangan', 'Clapping'),
    emoji('🙏', 'Berdoa', 'Praying'),
    emoji('💪', 'Kuat', 'Strong'),
    emoji('👋', 'Lambai', 'Waving'),
    emoji('👉', 'Tunjuk kanan', 'Point right'),
    emoji('👇', 'Tunjuk bawah', 'Point down'),
    emoji('👌', 'Oke', 'OK'),
    emoji('🤞', 'Semoga', 'Fingers crossed'),
    emoji('🤝', 'Jabat tangan', 'Handshake'),
  ] },
  { id: 'things', stickers: [
    emoji('🔥', 'Api', 'Fire'),
    emoji('✨', 'Kilau', 'Sparkles'),
    emoji('💯', 'Seratus', 'Hundred'),
    emoji('🎁', 'Hadiah', 'Gift'),
    emoji('🎈', 'Balon', 'Balloon'),
    emoji('🎉', 'Konfeti', 'Confetti'),
    emoji('🏆', 'Piala', 'Trophy'),
    emoji('🚀', 'Roket', 'Rocket'),
    emoji('📷', 'Kamera foto', 'Camera'),
    emoji('💰', 'Uang', 'Money'),
    emoji('☕', 'Kopi', 'Coffee'),
    emoji('🎂', 'Kue', 'Cake'),
  ] },
  { id: 'nature', stickers: [
    emoji('🌞', 'Matahari', 'Sun'),
    emoji('🌈', 'Pelangi', 'Rainbow'),
    emoji('🌴', 'Pantai', 'Beach'),
    emoji('🌸', 'Bunga', 'Flower'),
    emoji('🐱', 'Kucing', 'Cat'),
    emoji('🐶', 'Anjing', 'Dog'),
    emoji('🦋', 'Kupu-kupu', 'Butterfly'),
    emoji('🌍', 'Bumi', 'Earth'),
  ] },
  { id: 'shapes', stickers: [
    shape('heart', '#ff485c', 'Hati', 'Heart'),
    shape('star', '#ffd140', 'Bintang', 'Star'),
    shape('circle', '#ffffff', 'Lingkaran', 'Circle'),
    shape('square', '#ffffff', 'Kotak', 'Square'),
    shape('triangle', '#3ad6e0', 'Segitiga', 'Triangle'),
    shape('hexagon', '#5896ff', 'Segi enam', 'Hexagon'),
    shape('diamond', '#3ad6e0', 'Ketupat', 'Diamond'),
    shape('cloud', '#ffffff', 'Awan', 'Cloud'),
    shape('lightning', '#ffd140', 'Kilat', 'Lightning'),
    shape('crown', '#ffd140', 'Mahkota', 'Crown'),
  ] },
  { id: 'arrows', stickers: [
    shape('arrow-fat-right', '#ff485c', 'Panah kanan', 'Arrow right'),
    shape('arrow-fat-left', '#ff485c', 'Panah kiri', 'Arrow left'),
    shape('arrow-fat-up', '#ffd140', 'Panah atas', 'Arrow up'),
    shape('arrow-fat-down', '#ffd140', 'Panah bawah', 'Arrow down'),
    shape('arrow-circle-right', '#3ad6e0', 'Lingkar kanan', 'Circled right'),
    shape('arrow-circle-down', '#3ad6e0', 'Lingkar bawah', 'Circled down'),
    shape('arrow-bend-down-right', '#ffffff', 'Belok turun', 'Turn down'),
    shape('cursor-click', '#ffffff', 'Klik di sini', 'Click here'),
  ] },
  { id: 'signs', stickers: [
    shape('check-circle', '#4ad678', 'Centang', 'Tick'),
    shape('x-circle', '#ff485c', 'Silang', 'Cross'),
    shape('warning', '#ffd140', 'Awas', 'Warning'),
    shape('question', '#5896ff', 'Tanya', 'Question'),
    shape('bell', '#ffd140', 'Lonceng', 'Bell'),
    shape('chat-circle-dots', '#ffffff', 'Balon obrolan', 'Chat bubble'),
    shape('thumbs-up', '#5896ff', 'Suka', 'Like'),
    shape('map-pin', '#ff485c', 'Lokasi', 'Location'),
    shape('play-circle', '#ffffff', 'Putar', 'Play'),
    shape('megaphone', '#ff485c', 'Pengeras', 'Megaphone'),
    shape('shopping-cart', '#3ad6e0', 'Keranjang', 'Cart'),
    shape('percent', '#ff485c', 'Diskon', 'Percent'),
  ] },
] as const satisfies readonly { id: string; stickers: readonly Sticker[] }[]
