/** Who runs Carousely and how to reach them: the site footer, the legal pages and support links. */
export const COMPANY = {
  name: 'Carousely',
  email: 'support@carousely.ai.id',
  phone: '+62 895 09046152',
  phoneHref: 'tel:+6289509046152',
  address: [
    'Equity Tower 17th Floor, Jl. Jend. Sudirman Kav. 52-53 (SCBD), RT.5/RW.3',
    'Senayan, Kota Jakarta Selatan, DKI Jakarta 12190',
  ],
  instagram: 'https://www.instagram.com/carousely.ai/',
  /** Fixed rather than read from the clock, which Cache Components refuse during a prerender. */
  copyrightYear: 2026,
} as const

/** A mailto: link to support, with the subject filled in when given. */
export const supportMailto = (subject?: string) =>
  `mailto:${COMPANY.email}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`
