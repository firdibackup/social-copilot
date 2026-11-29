/**
 * Search over the template packs, whose titles are Canva's English ones: an Indonesian word also finds its English
 * counterparts, so "kopi" finds "Coffee Shop". Every word of the query must match.
 */
const SYNONYMS: Record<string, string[]> = {
  kopi: ['coffee', 'cafe', 'café'],
  kafe: ['cafe', 'café', 'coffee'],
  properti: ['real estate', 'property', 'home', 'house'],
  rumah: ['home', 'house', 'real estate'],
  makanan: ['food', 'menu', 'restaurant', 'dessert', 'pizza', 'burger'],
  kuliner: ['food', 'menu', 'restaurant'],
  restoran: ['restaurant', 'menu', 'food'],
  kue: ['cake', 'bakery', 'dessert', 'pastry'],
  roti: ['bakery', 'bread', 'pastry'],
  minuman: ['drink', 'coffee', 'tea', 'juice'],
  perawatan: ['skincare', 'beauty', 'care'],
  kecantikan: ['beauty', 'skincare', 'makeup', 'cosmetic'],
  kosmetik: ['makeup', 'cosmetic', 'beauty'],
  perhiasan: ['jewelry', 'jewellery'],
  busana: ['fashion', 'clothing', 'outfit'],
  baju: ['fashion', 'clothing', 'outfit'],
  klinik: ['clinic', 'medical', 'health', 'dental'],
  kesehatan: ['health', 'wellness', 'medical'],
  olahraga: ['fitness', 'gym', 'sport', 'workout'],
  kursus: ['course', 'class', 'education', 'learning'],
  pendidikan: ['education', 'school', 'learning'],
  bisnis: ['business', 'company', 'corporate'],
  keuangan: ['finance', 'financial', 'money', 'investment'],
  teknologi: ['tech', 'technology', 'digital', 'ai'],
  aplikasi: ['app', 'software', 'digital'],
  promo: ['promo', 'sale', 'discount', 'offer'],
  diskon: ['sale', 'discount', 'offer'],
  tips: ['tips', 'guide', 'how to'],
  wisata: ['travel', 'tour', 'trip'],
  hewan: ['pet', 'animal', 'dog', 'cat'],
  anak: ['kids', 'children', 'baby'],
  pernikahan: ['wedding', 'bride'],
  tanaman: ['plant', 'garden', 'flower'],
  bunga: ['flower', 'floral', 'florist'],
}

/** Whether a pack's title (and its style's name) has every word of the query, or an English counterpart of it. */
export function matchesPack(title: string, styleLabel: string, query: string): boolean {
  const text = `${title} ${styleLabel}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)
    .every((word) => text.includes(word) || (SYNONYMS[word] ?? []).some((synonym) => text.includes(synonym)))
}
