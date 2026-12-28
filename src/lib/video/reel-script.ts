import 'server-only'
import { randomUUID } from 'node:crypto'
import { AiOutputError, snippetOf } from '../ai'
import { saysRelativeDay, withoutRelativeDay } from '../boost-article'
import type { ContentLanguage } from '../ai-language'
import { calmHook, type BoostStory } from '../boost-script'
import type { BrandContext } from '../brand-options'
import { writerCompletion } from '../content-ai'
import { clip } from '../script-options'
import { TEMPLATE_CAPTION_MAX } from '../template-fill-ai'
import type { Motion, Transition } from './doc'
import { VideoError } from './error'
import { REEL_PICTURES, VOICE_TEXT_MAX, type ReelPicture, type ReelScene } from './options'
import { buildReelMessages, REEL_LIMITS, reelFixMessage, reelReviseMessage, reelSourceLine, SPEED } from './reel-prompt'
import { changeCard, changesIn, claimedAmounts, exactOnCard, halfChanges, hiddenChanges, knownOwner, namesOwner, noChangeOnCard, ownedCard, parseCard, partsOf, sentencesOf, strangeOnCard, unsaidOnCard } from './reel-card-check'
import { lastJson } from './reel-drawings'
import type { ReelCard } from './reel-cards'
import { showsProduct } from './reel-named'
import { brokenMark, misread, repairSpoken, shownOf, spokenOf } from './spoken'

export interface ReelScript {
  scenes: ReelScene[]; caption: string; sensitive: boolean
  /** People died or were hurt, or a disaster struck. */
  grief: boolean
  /** Fraud, theft, a scandal: no trader, shop or person in the picture who could be taken for the culprit. */
  crime: boolean
  /** Grief, a disaster, an accident or a crime: no Reels is made of it, for nobody. */
  offLimits: boolean
  /** Grief gets no pictures by AI; a fraud may. */
  mayDraw: boolean
  /** The one branded product the whole story is about: no other picture than the news's own or one of exactly it. */
  product?: string
}

const MOTIONS: readonly Motion[] = ['none', 'zoomIn', 'zoomOut', 'panLeft', 'panRight', 'panUp', 'panDown']
const LOUD: readonly Transition[] = ['zoom', 'circle', 'blur', 'spin', 'glitch']
const TRANSITIONS: readonly Transition[] = ['none', 'fade', 'fadeBlack', 'fadeWhite', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'pushLeft', 'pushUp', 'wipeLeft', 'wipeUp', ...LOUD]
const BANNED = [
  'sebenarnya', 'pada dasarnya', 'perlu diketahui', 'di era digital', 'tahukah kamu', 'ternyata', 'game changer',
  'gila', 'geger', 'heboh', 'wajib tahu', 'viral', 'fyp', 'rahasia', 'dijamin', 'pasti berhasil', 'terbaik', 'nomor 1', 'termurah', 'terlaris', 'anda',
]
/** Only for an English script: in Indonesian these turn up inside names. */
const BANNED_ENGLISH = ['insane', 'shocking', 'must-know', 'must know', 'secret', 'best', 'cheapest', 'ultimate', "you won't believe"]
/** Death and violence, in the title or summary, whatever the model says. */
const HARD = /\b(meninggal|(?:me)?tewas(?:kan)?|wafat|jenazah|mayat|(?<!suka (?:dan )?)duka|pembunuhan|dibunuh|mutilasi|penembakan|penikaman|penganiayaan|dianiaya|penculikan|diculik|bunuh diri|pemerkosaan|pelecehan|terorisme|kerusuhan|korban (?:jiwa|luka|tewas)|dies|died|dead|killed|murder)\b/i
/** The same, unless the story only tells how to keep it from happening ("Cegah kebakaran dari power bank"). */
const EVENT = /\b(banjir(?! (?:promo|diskon|order|pesanan|produk|impor|barang|pujian|hadiah|pengunjung))|kebanjiran(?! (?:order|pesanan))|gempa|(?:tanah )?longsor|tsunami|bencana|erupsi|gunung meletus|puting beliung|karhutla|kecelakaan|tabrakan|tertabrak|terguling|tenggelam|kebakaran|terbakar|luka-luka|korban (?:hilang|selamat)|earthquakes?|floods?|landslides?|eruptions?|wildfires?|crash(?:es|ed)?)\b/i
const TIPS = /\b(tips|cara|cegah|mencegah|pencegahan|hindari|menghindari|kiat|langkah|aturan|risiko|bahaya|berbahaya|bisa (?:memicu|picu|menyebabkan)|agar|supaya|how to|avoid|prevent|risk)\b/i
const DIVISIVE = /\b(sara|pemilu|pilkada)\b/i
const TENSE = /\b(korban|korupsi|tersangka|demo)\b/i
const CRIME = /\b([pm]enipu(?:an)?|penyelundupan|pembobolan|dibobol|pencabulan|(?:di|ter)?tipu(?:an)?|(?:pen|men|di)?curi(?:an)?(?! (?:perhatian|hati|start|waktu|pandang))|maling|(?:pe)?rampok(?:an)?|begal|jambret|pemerasan|pemalsuan|(?<!\b(?:mata|gigi|kuku|rambut|bunga|tanaman|daun) )palsu|gadungan|penggelapan|judol|judi|narkoba|korupsi|suap|pungli|tersangka|terdakwa|kriminal|kejahatan|skandal|bodong|scam(?:s|mers?)?|fraud|theft|thie(?:f|ves)|fake|scandal|corruption)\b/i

/** The first paragraph or two: what the story is about. Further down any story may name a death. */
const LEAD = 500
/**
 * Whether the story tells by itself, before anything is written or paid, that no Reels is made of it: its title or summary
 * speaks of a death, a disaster, an accident or a crime, or its article opens with a death. A story that may only be
 * advice against one ("Cegah kebakaran dari power bank") is left to the writer, who reads it whole.
 */
export function isGriefOrCrime({ title, summary, article = '' }: Pick<BoostStory, 'title' | 'summary'> & Partial<Pick<BoostStory, 'article'>>): boolean {
  const about = `${title} ${summary}`
  return HARD.test(`${about} ${article.slice(0, LEAD)}`) || ((EVENT.test(about) || CRIME.test(about)) && !TIPS.test(about))
}

/** What the news doesn't tell. Worth a sentence, but in the middle: as its last words it leaves the viewer with nothing. */
const UNKNOWN = /\b(?:(?:belum|tidak|tak)\s+(?:\p{L}+\s+)?(?:(?:disebut|menyebut|dirinci|merinci)(?:kan)?|dijelaskan|menjelaskan|diumumkan|mengumumkan|diketahui|ada (?:keterangan|kabar|informasi|kepastian))|belum (?:jelas|pasti)|(?:hasn't|has not|haven't|have not|doesn't|does not|didn't|did not|yet to)\s+(?:\p{L}+\s+)?(?:say|said|name|named|mention\p{L}*|disclose\p{L}*|give|given|reveal\p{L}*|confirm\p{L}*|specif\p{L}*)|unclear|unknown|undisclosed|not (?:yet )?(?:been )?(?:known|disclosed|mentioned|specified|announced))(?!\p{L})/iu
/** The same about the news itself. That is our reading of it, not a fact in it: never said (QA, 28 Dec 2026: the article had not even been read). */
const ABOUT_NEWS = /(?<!\p{L})(?:berita|beritanya|artikel(?:nya)?|laporan(?:nya)?|sumber(?:nya)?|media(?:nya)?|kabar(?:nya)?|the (?:story|article|report|news|outlet))(?!\p{L})[^.!?]{0,40}$/iu
/** "Namanya ada di layar": what is on the screen may well be a picture. */
const ON_SCREEN = /(?<!\p{L})(?:di layar(?:mu| ini)?|on (?:the |your )?screen)\s*(?:[.,!?]|$)/iu
const SOURCE = /^(?:sumber|source)\s*:/i
/** Words for this very moment, wrong by the time a reel is watched. Only looked for in the opening and the end; "sekarang" may be needed in between ("dulu ..., sekarang ..."). */
const NOW = /(?<!\p{L})(?:kini|sekarang|baru saja|just|now)(?!\p{L})/iu
/** For a last scene of which nothing is left. Neither says anything about the news. */
const CLOSING = {
  id: { plain: 'Ringkasannya ada di caption.', calm: 'Tunggu keterangan resmi sebelum membagikan kabar ini.' },
  en: { plain: 'The summary is in the caption.', calm: 'Wait for official word before you share this.' },
}

const flat = (value: unknown, max: number) => typeof value === 'string' ? clip(value.replace(/\s+/g, ' ').trim(), max) : ''
/** Text on the screen, or that can end up there: a {shown|spoken} marker the model wrote where it doesn't belong is only its shown half. */
const shownText = (value: unknown, max: number) => typeof value === 'string' ? flat(shownOf(value), max) : ''
const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length
const pick = <T extends string>(value: unknown, allowed: readonly T[], otherwise: T): T => allowed.find((one) => one === value) ?? otherwise

/** Digits only, without the zeros behind them: "Rp1.500.000", "1,5" and "1,50" all start as "15". */
const digits = (text: string) => text.replace(/\D/g, '')
const numbersIn = (text: string) => (text.match(/\d[\d.,:]*/g) ?? []).map(digits).filter(Boolean)

/** Numbers of two digits and up that the story doesn't have. A single digit is usually a count ("3 hal"). */
export function unknownNumbers(text: string, story: BoostStory): string[] {
  const known = numbersIn([story.title, story.summary, story.article, story.date].join(' '))
  const same = (wanted: string) => known.some((number) => number === wanted || number.replace(/0+$/, '') === wanted.replace(/0+$/, ''))
  return [...new Set(numbersIn(text).filter((number) => number.length > 1 && !same(number)))]
}

/** The script in the model's answer. What code can put right by itself is put right here, the rest is for reelIssues. */
/** The product the whole story is about: the one the writer names, if the title or summary has it, else the only one its scenes name. */
function leadProduct(claimed: string, scenes: readonly ReelScene[], { title, summary }: BoostStory): string | undefined {
  if (claimed) return showsProduct(`${title} ${summary}`, claimed) ? claimed : undefined
  const named = [...new Set(scenes.flatMap(({ product }) => product || []))].sort((a, b) => a.length - b.length)
  return named.length && named.every((name) => showsProduct(name, named[0])) && showsProduct(title, named[0]) ? named[0] : undefined
}

export function parseReelAnswer(content: string, story: BoostStory, language: ContentLanguage): ReelScript {
  const answer = lastJson(content)
  const listed: unknown[] = Array.isArray(answer?.adegan) ? answer.adegan : []
  const about = `${story.title} ${story.summary}`
  const grief = answer?.duka === true || HARD.test(about) || (EVENT.test(about) && !(answer?.duka === false && TIPS.test(about)))
  const sensitive = answer?.sensitif === true || grief || DIVISIVE.test(about) || TENSE.test(about)
  const crime = CRIME.test(about)
  const offLimits = grief || answer?.kejahatan === true || (crime && !(answer?.kejahatan === false && TIPS.test(about)))
  const mayDraw = !sensitive || (crime && !grief && !DIVISIVE.test(about))
  let loud = 0
  const transitionOf = (value: unknown, scene: number): Transition => {
    if (scene === 0) return 'none'
    const kind = pick(value, TRANSITIONS, 'fade')
    if (sensitive) return kind === 'fadeBlack' ? kind : 'fade'
    return LOUD.includes(kind) && ++loud > 2 ? 'fade' : kind
  }
  const scenes = listed.slice(0, REEL_LIMITS.scenes.max).flatMap((value, scene): ReelScene[] => {
    const row = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    const visual = (row.visual && typeof row.visual === 'object' ? row.visual : {}) as Record<string, unknown>
    const say = flat(row.suara, VOICE_TEXT_MAX)
    const queries: unknown[] = Array.isArray(visual.kata_kunci) ? visual.kata_kunci : []
    const wanted: ReelPicture = pick(visual.jenis, REEL_PICTURES, 'commons_foto')
    const motion = pick(row.gerak, MOTIONS, 'zoomIn')
    return say ? [{
      id: randomUUID(), voice: shownOf(say), say, onScreen: shownText(row.teks_layar, 60),
      queries: [...new Set(queries.map((query) => shownText(query, 60)).filter(Boolean))].slice(0, 3), scene: shownText(visual.adegan_ai, 400),
      product: shownText(visual.produk, 60) || undefined, card: parseCard(row.kartu) ?? undefined,
      owner: knownOwner(shownText(row.pemilik_angka, 50), story),
      picture: !mayDraw && wanted === 'gambar_ai' ? 'commons_foto' : wanted,
      motion: sensitive && motion !== 'zoomOut' && motion !== 'none' ? 'zoomIn' : motion, transition: transitionOf(row.transisi, scene),
    }] : []
  })
  if (!answer || !scenes.length) throw new AiOutputError(snippetOf(content))
  scenes[0] = { ...scenes[0], onScreen: calmHook(scenes[0].onScreen) }
  const source = reelSourceLine(story, language)
  let caption = typeof answer.caption === 'string' ? shownOf(answer.caption).replace(/\r\n/g, '\n').trim() : ''
  if (!caption.includes(story.url)) caption = `${clip(caption, TEMPLATE_CAPTION_MAX - source.length - 2)}\n\n${source}`.trim()
  const product = leadProduct(shownText(answer?.produk_utama, 60), scenes, story)
  return { scenes, caption: clip(caption, TEMPLATE_CAPTION_MAX), sensitive, grief, crime, offLimits, mayDraw, ...(product && { product }) }
}

/** Sentences on what the news leaves out. Only the news itself may say that something isn't known yet. */
const isSilence = (sentence: string, story: BoostStory) => {
  const line = shownOf(sentence).replaceAll('’', "'")
  const found = line.match(UNKNOWN)
  return Boolean(found) && (ABOUT_NEWS.test(line.slice(0, found!.index)) || !UNKNOWN.test(`${story.summary} ${story.article}`.replaceAll('’', "'")))
}
const silentIn = (text: string, story: BoostStory) => text.split('\n').flatMap(sentencesOf).filter((sentence) => isSilence(sentence, story))
const withoutSilence = (text: string, story: BoostStory) => text.split('\n').map((line) => sentencesOf(line).filter((sentence) => !isSilence(sentence, story)).join(' ')).join('\n')

const inventedIn = ({ scenes, caption }: ReelScript, story: BoostStory) =>
  unknownNumbers([...scenes.flatMap((scene) => [scene.voice, scene.onScreen]), caption.replaceAll(story.url, '')].join(' '), story)

const titleOf = (onScreen: string) => onScreen.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').trim()
/** Which scenes repeat the title of one before them. */
const twinTitles = (scenes: readonly ReelScene[]) => {
  const titles = scenes.map((scene) => titleOf(scene.onScreen))
  return titles.map((title, index) => title !== '' && titles.indexOf(title) < index)
}

/** A number told as a fact that is somebody's claim, or one group's number told as everybody's (QA, 28 Dec 2026). */
const oneSided = (say: string, owner: string | undefined, story: BoostStory) => ({
  claims: namesOwner(say, owner, story) ? [] : claimedAmounts(say, story), hidden: hiddenChanges(say, story),
})
const HOW_OWNED = 'Sebut siapa yang mengatakannya dan isi "pemilik_angka" (orang, lembaga, atau surveinya, bukan medianya).'

/** Slips a viewer is misled by. A script with fewer of these always beats one with fewer of the others. */
export function reelFaults(script: ReelScript, story: BoostStory): string[] {
  const { scenes, caption } = script
  const named = scenes.map(({ product }) => Boolean(product))
  const most = Math.floor(scenes.length / 2)
  return [
    ...scenes.flatMap((scene, index) => halfChanges(`${scene.voice} ${scene.onScreen}`, story).map((change) =>
      `Adegan ${index + 1}: angka yang berubah harus lengkap di suara, ${change}. Kalau nilai awalnya tidak ada di berita, jangan pakai angka itu.`)),
    ...scenes.flatMap((scene, index) => (silentIn(`${scene.voice}\n${scene.onScreen}`, story).length ? [`Adegan ${index + 1}: jangan membicarakan hal yang tidak ada di berita. Ganti dengan fakta dari berita, atau hapus.`] : [])),
    ...scenes.flatMap(({ voice, owner }, index) => {
      const { claims, hidden } = oneSided(voice, owner, story)
      return [
        ...(claims.length ? [`Adegan ${index + 1}: ${claims.join(', ')} adalah ucapan atau hasil satu pihak, bukan fakta umum. ${HOW_OWNED}`] : []),
        ...(hidden.length ? [`Adegan ${index + 1}: golongan lain di berita berubah ${hidden.join('; ')}. Sebut semuanya, atau sebut jelas golongan mana yang kamu maksud.`] : []),
      ]
    }),
    ...scenes.flatMap(({ voice, onScreen, card }, index) => ([voice, onScreen, ...(card ? partsOf(card) : [])].some(saysRelativeDay)
      ? [`Adegan ${index + 1}: tanpa "hari ini", "besok", "kemarin", atau "tadi". Tulis tanggalnya bila ada di berita, kalau tidak jangan sebut waktu.`] : [])),
    ...(saysRelativeDay(caption) ? ['Caption: tanpa "hari ini", "besok", "kemarin", atau "tadi". Tulis tanggalnya, atau jangan sebut waktu.'] : []),
    ...scenes.flatMap(({ voice }, index) => (ON_SCREEN.test(voice) ? [`Adegan ${index + 1}: jangan menyuruh penonton membaca layar. Ucapkan sendiri isinya.`] : [])),
    ...(silentIn(caption, story).length ? ['Caption: jangan membicarakan hal yang tidak ada di berita.'] : []),
    ...(named.filter(Boolean).length > most || named.some((one, index) => one && named[index + 1] && named[index + 2])
      ? [`${named.filter(Boolean).length} adegan menyebut nama barang bermerek. Paling banyak ${most}, dan tidak lebih dari 2 berurutan. Kumpulkan namanya di satu kartu "daftar", adegan lain bicara tentang jenis barangnya secara umum.`] : []),
  ]
}

const cardIssues = ({ scenes }: ReelScript, story: BoostStory): string[] => scenes.flatMap((scene, index) => {
  const { card } = scene
  if (!card) return [`Adegan ${index + 1}: "kartu" belum ada, atau isinya lebih panjang dari batasnya.`]
  const strange = strangeOnCard(card, story)
  const exact = exactOnCard(card, story)
  const unsaid = unsaidOnCard(card, scene)
  const { claims, hidden } = oneSided(partsOf(card).join(' '), scene.owner, story)
  return [
    ...(claims.length ? [`Adegan ${index + 1}: angka di "kartu" (${claims.join(', ')}) milik satu pihak. Tulis pemiliknya di kartu itu juga.`] : []),
    ...(hidden.length ? [`Adegan ${index + 1}: di "kartu" hanya satu golongan. Tulis juga ${hidden.join('; ')}, atau beri label golongannya.`] : []),
    ...(strange.length ? [`Adegan ${index + 1}: di "kartu" ada yang tidak ada di berita: ${strange.join(', ')}. Tulis persis seperti di berita; huruf besar hanya di awal dan untuk nama.`] : []),
    ...(exact.length ? [`Adegan ${index + 1}: di berita angkanya tidak pasti. Tulis di "kartu": ${exact.join(', ')} (atau tanda + di belakang angkanya bila tidak muat).`] : []),
    ...(unsaid.length ? [`Adegan ${index + 1}: angka di "kartu" tidak diucapkan di adegan itu: ${unsaid.join(', ')}. Pakai angka yang ada di "suara", atau kartu "kalimat".`] : []),
    ...(noChangeOnCard(card, story) ? [`Adegan ${index + 1}: kedua nilai itu bukan angka yang berubah, tetapi dua pilihan. Pakai "daftar", bukan "perbandingan".`] : []),
  ]
})

const secondsOf = (scenes: readonly ReelScene[], perSecond: number) => scenes.reduce((sum, { say }) => sum + spokenOf(say).length / perSecond + SPEED.gapSeconds, 0)

/** What is wrong with a script, in words the model can act on. */
export function reelIssues(script: ReelScript, story: BoostStory, language: ContentLanguage): string[] {
  const { scenes, caption } = script
  const { scenes: count, seconds, words } = REEL_LIMITS
  const last = scenes[scenes.length - 1]
  const invented = inventedIn(script, story)
  const spoken = scenes.map((scene) => spokenOf(scene.say))
  const twins = twinTitles(scenes)
  const lasts = (perSecond: number) => secondsOf(scenes, perSecond)
  const seen = [...scenes.flatMap((scene) => [scene.voice, scene.onScreen]), caption.replace(/https?:\S+|#\S+/g, ' ')].join(' ').toLowerCase().replaceAll('’', "'")
  const banned = (language === 'en' ? [...BANNED, ...BANNED_ENGLISH] : BANNED).filter((word) => new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'u').test(seen))
  return [
    ...reelFaults(script, story),
    ...cardIssues(script, story),
    ...(scenes.length < count.min ? [`Baru ${scenes.length} adegan, harus ${count.min} sampai ${count.max}.`] : []),
    ...(lasts(SPEED.ardi) < seconds.min ? [`Naskah terlalu pendek, kira-kira ${Math.round(lasts(SPEED.ardi))} detik. Total ucapan harus 380 sampai 520 huruf.`] : []),
    ...(lasts(SPEED.gadis) > seconds.max ? [`Naskah terlalu panjang, kira-kira ${Math.round(lasts(SPEED.gadis))} detik. Total ucapan harus 380 sampai 520 huruf.`] : []),
    ...(spoken[0].length > REEL_LIMITS.hookSpoken ? [`Hook ${spoken[0].length} karakter saat dibaca, paling banyak ${REEL_LIMITS.hookSpoken}. Pindahkan rinciannya ke teks_layar.`] : []),
    ...scenes.flatMap((scene, index) => {
      const said = wordsIn(scene.voice)
      const wrong = language === 'en' ? [] : misread(scene.say)
      return [
        ...(said < words.min || said > words.max ? [`Adegan ${index + 1}: ${said} kata tampil, harus ${words.min} sampai ${words.max}.`] : []),
        ...(spoken[index].length > REEL_LIMITS.spoken ? [`Adegan ${index + 1}: ucapan ${spoken[index].length} huruf, paling banyak ${REEL_LIMITS.spoken}.`] : []),
        ...(wordsIn(scene.onScreen) > REEL_LIMITS.screenWords || scene.onScreen.length > REEL_LIMITS.screen ? [`Adegan ${index + 1}: teks_layar terlalu panjang, paling banyak ${REEL_LIMITS.screenWords} kata dan ${REEL_LIMITS.screen} huruf.`] : []),
        ...(twins[index] ? [`Adegan ${index + 1}: teks_layar "${scene.onScreen}" sudah dipakai adegan sebelumnya. Tulis hal lain dari kalimat adegan itu, atau kosongkan.`] : []),
        ...(language !== 'en' && /\d/.test(spoken[index]) ? [`Adegan ${index + 1}: ada angka yang belum ditulis {tampil|ucap}.`] : []),
        ...(brokenMark(scene.say) ? [`Adegan ${index + 1}: penanda {tampil|ucap} tidak lengkap. Tulis kedua bagiannya dan tutup kurungnya.`] : []),
        ...(wrong.length ? [`Adegan ${index + 1}: bacaan ini tidak sama dengan angkanya: ${wrong.join(', ')}.`] : []),
        ...(/["“”]/.test(scene.voice) ? [`Adegan ${index + 1}: tanpa tanda kutip di suara.`] : []),
      ]
    }),
    ...(banned.length ? [`Kata terlarang: ${banned.join(', ')}.`] : []),
    ...(!scenes.some((scene) => scene.voice.toLowerCase().includes(story.source.toLowerCase())) ? [`Nama media "${story.source}" harus disebut sekali di suara, di adegan tengah, mis. "Menurut ${story.source}, ...".`] : []),
    ...(isOpenEnd(last.voice) || isOpenEnd(last.onScreen) ? ['Adegan penutup berisi hal yang belum disebut di berita. Pindahkan ke adegan tengah.'] : []),
    ...(sentencesOf(last.voice).some((sentence) => SOURCE.test(sentence)) ? ['Adegan penutup tidak membacakan "Sumber: ...", karena sudah tertulis di layar.'] : []),
    ...(script.sensitive && last.voice.includes('?') ? ['Adegan penutup berita sensitif bukan pertanyaan. Pakai bentuk E.'] : []),
    ...[0, scenes.length - 1].flatMap((index) => (NOW.test(scenes[index].voice) ? [`Adegan ${index + 1}: tanpa "kini", "sekarang", atau "baru saja". Pakai tanggal dari berita atau tanpa keterangan waktu.`] : [])),
    ...(titleOf(scenes[0].onScreen) !== '' && titleOf(scenes[0].onScreen) === titleOf(scenes[0].voice) ? ['Adegan 1: teks_layar sama dengan ucapannya. Isi dengan nama, tanggal, atau angka yang tidak diucapkan.'] : []),
    ...(invented.length ? [`Angka ini tidak ada di berita, hapus atau tulis persis seperti di berita: ${invented.join(', ')}.`] : []),
  ]
}

const isOpenEnd = (text: string) => UNKNOWN.test(shownOf(text).replaceAll('’', "'"))

/** The last scene without what the news doesn't tell, without the source, which the screen already names, and without a question under sad news. */
export function closeReel(script: ReelScript, language: ContentLanguage): ReelScript {
  const last = script.scenes[script.scenes.length - 1]
  const kept = sentencesOf(last.say).filter((sentence) => !isOpenEnd(sentence) && !SOURCE.test(sentence) && !(script.sensitive && sentence.includes('?')))
  const say = kept.join(' ') || CLOSING[language === 'en' ? 'en' : 'id'][script.sensitive ? 'calm' : 'plain']
  const onScreen = isOpenEnd(last.onScreen) ? '' : last.onScreen
  return { ...script, scenes: [...script.scenes.slice(0, -1), { ...last, say, voice: shownOf(say), onScreen }] }
}

/** Its first word as it stands inside a sentence: small, unless the news always writes it with a capital. */
const inside = (line: string, story: BoostStory) => {
  const [first = ''] = line.split(/[^\p{L}]/u)
  const small = first.toLowerCase()
  return first && first !== first.toUpperCase() && new RegExp(`(?<!\\p{L})${small}(?!\\p{L})`, 'u').test(`${story.summary} ${story.article}`) ? small + line.slice(first.length) : line
}

/** The scene without words on what the news leaves out and without "besok", its numbers with their owner; null when it would still mislead. */
function settleScene(scene: ReelScene, story: BoostStory, language: ContentLanguage): ReelScene | null {
  const { owner } = scene
  const kept = sentencesOf(withoutRelativeDay(scene.say)).filter((sentence) => !isSilence(sentence, story)).map((sentence) =>
    owner && oneSided(shownOf(sentence), owner, story).claims.length && !namesOwner(scene.voice, owner, story)
      ? `${language === 'en' ? 'According to' : 'Menurut'} ${owner}, ${inside(sentence, story)}` : sentence)
  const say = kept.join(' ')
  if (!say) return null
  const voice = shownOf(say)
  const { claims, hidden } = oneSided(voice, owner, story)
  if (claims.length || hidden.length) return null
  const title = isSilence(scene.onScreen, story) ? '' : withoutRelativeDay(scene.onScreen)
  const half = oneSided(title, owner, story)
  const next = { ...scene, say, voice, onScreen: half.claims.length || half.hidden.length ? '' : title }
  const holds = (card: ReelCard) => !strangeOnCard(card, story).length && !exactOnCard(card, story).length && !noChangeOnCard(card, story)
    && !unsaidOnCard(card, next).length && !partsOf(card).some(saysRelativeDay)
  const owned = (card: ReelCard | null | undefined) => {
    const shown = card && partsOf(card).join(' ')
    if (!card || !shown || hiddenChanges(shown, story).length) return undefined
    return !oneSided(shown, owner, story).claims.length ? card : (owner && ownedCard(card, owner, language)) || undefined
  }
  const card = owned(scene.card && holds(scene.card) ? scene.card : undefined)
  const change = owned(changeCard(next, language))
  return { ...next, card: change && card?.kind !== 'perbandingan' ? change : card, picture: changesIn(voice).length ? 'kartu_teks' : scene.picture }
}

/**
 * What code can still put right after the last try: no word on what the news leaves out, no day that is over by the time
 * it is watched, no claim told as a fact, and only cards that hold. A scene that still misleads goes, if the reel can do without.
 */
export function settleReel(script: ReelScript, story: BoostStory, language: ContentLanguage): ReelScript {
  const scenes = script.scenes.flatMap((scene) => settleScene(scene, story, language) ?? [])
    .map((scene, index) => (index || scene.transition === 'none' ? scene : { ...scene, transition: 'none' as const }))
  return { ...script, scenes, caption: withoutRelativeDay(withoutSilence(script.caption, story)).trim() }
}

/** A story about one product says which in its first two scenes: else as the opening title, under a hook that only says "tablet ini". */
export function nameProduct(script: ReelScript): ReelScript {
  const { product, scenes: [first, ...rest] } = script
  if (!product || product.length > REEL_LIMITS.screen || [first, ...rest.slice(0, 1)].some(({ voice, onScreen }) => showsProduct(`${voice} ${onScreen}`, product))) return script
  return { ...script, scenes: [{ ...first, onScreen: product }, ...rest] }
}

const TRIES = 3

/**
 * Writes the script, sending it back twice at most, and once more for a slip that misleads. The answer with the fewest
 * slips is used, because a hook that takes a second longer is no reason to fail; a number that isn't in the story, or a
 * script too short to be one, is.
 */
export async function writeReelScript(story: BoostStory, brand: BrandContext | null, language: ContentLanguage, voiceLabel: string, signal: AbortSignal): Promise<ReelScript> {
  const messages = buildReelMessages(story, brand, language, voiceLabel)
  let best: { script: ReelScript; issues: string[]; faults: number } | null = null
  let last = ''
  let issues: string[] = []
  for (let attempt = 0; (attempt < TRIES || (attempt === TRIES && best?.faults !== 0)) && (attempt === 0 || issues.length); attempt++) {
    last = await writerCompletion(attempt ? [...messages, { role: 'user', content: reelFixMessage(last, issues) }] : messages, signal, undefined, 'low')
    try {
      const script = parseReelAnswer(last, story, language)
      if (script.offLimits) throw new VideoError('story_sensitive')
      issues = reelIssues(script, story, language)
      const usable = script.scenes.length >= 4 && !inventedIn(script, story).length
      const faults = reelFaults(script, story).length
      if (usable && (!best || faults < best.faults || (faults === best.faults && issues.length < best.issues.length))) best = { script, issues, faults }
    } catch (error) {
      if (!(error instanceof AiOutputError)) throw error
      issues = ['Jawabannya bukan JSON dengan daftar "adegan" yang berisi "suara".']
    }
  }
  if (!best) throw new VideoError('script', issues.join(' '))
  if (best.issues.length) console.warn('[video] naskah dipakai dengan catatan:', best.issues)
  const settled = settleReel(best.script, story, language)
  if (settled.scenes.length < 4) throw new VideoError('script', best.issues.join(' '))
  const closed = nameProduct(closeReel(settled, language))
  const twins = twinTitles(closed.scenes)
  return { ...closed, scenes: closed.scenes.map((scene, index) => ({ ...scene, say: repairSpoken(scene.say), onScreen: twins[index] ? '' : scene.onScreen })) }
}

/** Fewer scenes than this, or shorter than a reel may be, is no longer the story. */
const REVISED_MIN = 5

/** The script without these scenes; null when that takes away its opening, its end or its source, or leaves too little. `from` as in `reviseReelScript`. */
export function shortenReel(script: ReelScript, out: readonly number[], story: BoostStory, language: ContentLanguage): { script: ReelScript; from: number[] } | null {
  const from = script.scenes.flatMap((_, scene) => (out.includes(scene) ? [] : [scene]))
  const scenes = from.map((scene) => script.scenes[scene])
  const source = story.source.toLowerCase()
  if (out.some((scene) => !scene || scene === script.scenes.length - 1 || script.scenes[scene].voice.toLowerCase().includes(source))) return null
  if (scenes.length < REVISED_MIN || secondsOf(scenes, SPEED.ardi) < REEL_LIMITS.seconds.min) return null
  const next = closeReel({ ...script, scenes }, language)
  return reelFaults(next, story).length > reelFaults(script, story).length ? null : { script: next, from }
}

/**
 * The script with only its `bare` scenes, those that found no picture, written again, joined or left out; null when that
 * came to nothing. `from` is the old number of every scene that kept its words, null for a new one. A new scene passes
 * the same checks as the script; one that doesn't leaves the old one in place.
 */
export async function reviseReelScript(
  script: ReelScript, bare: readonly number[], pictures: readonly string[],
  { story, brand, language, voiceLabel, signal }: { story: BoostStory; brand: BrandContext | null; language: ContentLanguage; voiceLabel: string; signal: AbortSignal },
): Promise<{ script: ReelScript; from: (number | null)[] } | null> {
  const messages = [...buildReelMessages(story, brand, language, voiceLabel), { role: 'user' as const, content: reelReviseMessage(script.scenes, bare, pictures) }]
  const source = story.source.toLowerCase()
  const final = script.scenes.length - 1
  let issues: string[] = []
  let answer = ''
  let best: { script: ReelScript; from: (number | null)[] } | null = null
  for (let turn = 0; turn < 2 && (turn === 0 || issues.length); turn++) {
    answer = await writerCompletion(turn ? [...messages, { role: 'user', content: reelFixMessage(answer, issues) }] : messages, signal, undefined, 'low')
    const listed = lastJson(answer)?.adegan
    const rows = new Map((Array.isArray(listed) ? listed as unknown[] : []).flatMap((value) => {
      const row = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
      const scene = Number(row.no) - 1
      return bare.includes(scene) ? [[scene, row] as const] : []
    }))
    issues = rows.size ? [] : ['Jawabannya bukan JSON dengan daftar "adegan" yang berisi "no" dan "tindakan".']
    if (!rows.size) continue
    const wanted = (scene: number) => { const row = rows.get(scene); return row?.tindakan === 'ganti' && typeof row.suara === 'string' && row.suara.trim() ? row : null }
    const parsed = parseReelAnswer(JSON.stringify({ sensitif: script.sensitive, duka: script.grief, adegan: script.scenes.map((_, scene) => wanted(scene) ?? { suara: 'x' }) }), story, language).scenes
    let scenes = script.scenes.map((scene, index): { scene: ReelScene; from: number | null } => {
      if (!wanted(index)) return { scene, from: index }
      const next = settleScene(parsed[index], story, language)
      const strange = unknownNumbers(`${parsed[index].voice} ${parsed[index].onScreen}`, story)
      const spoken = spokenOf(parsed[index].say).length
      const wrong = [
        ...(parsed[index].voice === scene.voice && parsed[index].onScreen === scene.onScreen ? [`Adegan ${index + 1}: kalimat dan teks layarnya sama dengan yang lama, padahal untuk itu tidak ada gambar. Bicarakan hal lain dari berita yang bisa dilihat, atau jawab "hapus" atau "tetap".`] : []),
        ...(strange.length ? [`Adegan ${index + 1}: angka ini tidak ada di berita: ${strange.join(', ')}.`] : []),
        ...(spoken > (index ? REEL_LIMITS.spoken : REEL_LIMITS.hookSpoken) * 1.15 ? [`Adegan ${index + 1}: ucapan ${spoken} huruf, terlalu panjang.`] : []),
        ...(next ? [] : [`Adegan ${index + 1}: menyesatkan atau membicarakan hal yang tidak ada di berita.`]),
        ...(scene.voice.toLowerCase().includes(source) && !parsed[index].voice.toLowerCase().includes(source) ? [`Adegan ${index + 1}: nama media "${story.source}" harus tetap disebut.`] : []),
      ]
      issues.push(...wrong)
      return wrong.length || !next ? { scene, from: index } : { scene: { ...next, say: repairSpoken(next.say) }, from: null }
    })
    for (const [index, row] of rows) {
      const left = scenes.filter(({ from }) => from !== index)
      if (row.tindakan !== 'hapus' || !index || index === final || script.scenes[index].voice.toLowerCase().includes(source)) continue
      if (left.length >= REVISED_MIN && secondsOf(left.map(({ scene }) => scene), SPEED.ardi) >= REEL_LIMITS.seconds.min) scenes = left
    }
    if (scenes.length === script.scenes.length && scenes.every(({ from }) => from !== null)) continue
    const closed = closeReel({ ...script, scenes: scenes.map(({ scene }) => scene) }, language)
    const twins = twinTitles(closed.scenes)
    const next = { ...closed, scenes: closed.scenes.map((scene, index) => (twins[index] ? { ...scene, onScreen: '' } : scene)) }
    const faults = reelFaults(next, story)
    if (faults.length > reelFaults(script, story).length) { issues.push(...faults); continue }
    best = { script: next, from: scenes.map(({ from }) => from) }
  }
  return best
}
