'use client'

import { useState } from 'react'
import { META_RANGE, TITLE_RANGE, titleTag, type BlogPostInput, type Check, type CheckId } from '@/lib/blog-options'

/** What each check says (SPEC.md §7). Blockers in red stop "Terbit"; warnings in yellow don't. */
const MESSAGES: Record<CheckId, (values: Record<string, string | number>) => string> = {
  title: () => 'Judul belum diisi.',
  slug: () => 'Slug tidak valid: huruf kecil, angka, tanda hubung, maks. 60.',
  slugTaken: () => 'Slug sudah dipakai artikel lain.',
  meta: () => 'Meta description belum diisi.',
  category: () => 'Pilih kategori.',
  cover: () => 'Pilih gambar sampul.',
  coverAlt: () => 'Alt sampul belum diisi (min. 5 karakter, bukan nama file).',
  imageAlt: (v) => `${v.count} gambar di isi belum punya alt yang layak.`,
  bodyH1: (v) => `Ada ${v.count} H1 di isi. Judul sudah H1; pakai H2/H3.`,
  previewLink: (v) => `${v.count} link ke localhost atau *.vercel.app.`,
  stockCredit: (v) => `${v.count} foto stok tanpa atribusi.`,
  canonical: () => 'Canonical hanya boleh https://carousely.ai.id/…',
  titleLength: (v) => `Judul SEO ${v.length} karakter (ideal ${TITLE_RANGE[0]}–${TITLE_RANGE[1]}).`,
  metaLength: (v) => `Meta ${v.length} karakter (ideal ${META_RANGE[0]}–${META_RANGE[1]}).`,
  keywordTitle: () => 'Kata kunci utama belum ada di judul.',
  keywordSlug: () => 'Kata kunci utama belum ada di slug.',
  keywordIntro: () => 'Kata kunci utama belum ada di 100 kata pertama.',
  keywordHeading: () => 'Kata kunci utama belum ada di satu H2.',
  keywordMeta: () => 'Kata kunci utama belum ada di meta description.',
  keywordDensity: (v) => `Kata kunci muncul ${v.count}× (>2,5%): terlalu sering, terdengar dipaksakan.`,
  thin: (v) => `Isi ${v.count} kata: mungkin terlalu tipis (<600).`,
  internalLinks: (v) => `Link internal ${v.count} (minimal 2).`,
  guideLink: () => 'Belum ada link ke /panduan/… atau /fitur.',
  unsourcedNumber: (v) => `${v.count} paragraf berisi angka tanpa link sumber: tambahkan sumber bertanggal.`,
  headingSkip: (v) => `Level heading melompat (H${v.from} → H${v.to}).`,
  cannibal: () => 'Kata kunci utama sama dengan artikel terbit lain:',
  duplicateTitle: () => 'Judul sama dengan artikel lain:',
  duplicateMeta: () => 'Meta sama dengan artikel lain:',
  heavyImage: (v) => `${v.count} gambar >250 KB setelah kompresi.`,
  noindex: () => 'Noindex aktif: artikel tidak akan muncul di Google.',
}

const KEYWORD_CHECKS: { id: CheckId; label: string }[] = [
  { id: 'keywordTitle', label: 'Judul' },
  { id: 'keywordSlug', label: 'Slug' },
  { id: 'keywordIntro', label: '100 kata pertama' },
  { id: 'keywordHeading', label: 'Satu H2' },
  { id: 'keywordMeta', label: 'Meta description' },
]

function Counter({ length, range }: { length: number; range: readonly [number, number] }) {
  const ok = length >= range[0] && length <= range[1]
  return <span className={`text-xs tabular-nums ${length === 0 ? 'text-zinc-400' : ok ? 'text-emerald-700' : 'text-amber-700'}`}>{length}/{range[1]}</span>
}

export function CheckList({ checks, tone }: { checks: Check[]; tone: 'block' | 'warn' }) {
  if (checks.length === 0) return null
  return (
    <ul className={`space-y-1 rounded-lg p-3 text-sm ${tone === 'block' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900'}`}>
      {checks.map((check, index) => (
        <li key={`${check.id}-${index}`}>
          {tone === 'block' ? '⛔ ' : '⚠ '}{MESSAGES[check.id](check.values ?? {})}
          {check.link && <> <a href={check.link.href} target="_blank" rel="noopener" className="underline">{check.link.title}</a></>}
        </li>
      ))}
    </ul>
  )
}

/** The editor's SEO side: counted fields, the keyword checklist, a Google snippet preview, and every check. */
export function SeoPanel({ post, set, blockers, warnings, keywordSet }: {
  post: BlogPostInput
  set: (patch: Partial<BlogPostInput>) => void
  blockers: Check[]
  warnings: Check[]
  keywordSet: boolean
}) {
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop')
  const title = titleTag(post.seoTitle, post.title).absolute
  const missing = new Set(warnings.map((check) => check.id))
  const shownWarnings = warnings.filter((check) => !KEYWORD_CHECKS.some((item) => item.id === check.id))

  return (
    <section aria-labelledby="seo-panel" className="space-y-3">
      <h3 id="seo-panel" className="font-semibold text-zinc-900">SEO</h3>
      <label className="block text-sm">
        <span className="flex justify-between font-medium text-zinc-700">Judul SEO (opsional) <Counter length={(post.seoTitle || post.title).length} range={TITLE_RANGE} /></span>
        <input value={post.seoTitle} maxLength={120} placeholder={post.title} onChange={(event) => set({ seoTitle: event.target.value })} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
      </label>
      <label className="block text-sm">
        <span className="flex justify-between font-medium text-zinc-700">Meta description <Counter length={post.metaDescription.length} range={META_RANGE} /></span>
        <textarea rows={3} maxLength={320} value={post.metaDescription} onChange={(event) => set({ metaDescription: event.target.value })} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2" />
      </label>
      <label className="block text-sm">
        <span className="font-medium text-zinc-700">Kata kunci utama</span>
        <input value={post.focusKeyword} maxLength={100} onChange={(event) => set({ focusKeyword: event.target.value })} placeholder="mis. cara membuat carousel instagram" className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
      </label>
      <label className="block text-sm">
        <span className="font-medium text-zinc-700">Kata kunci pendukung (maks. 5, pisahkan koma)</span>
        <input defaultValue={post.keywords.join(', ')} onBlur={(event) => set({ keywords: event.target.value.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 5) })} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
      </label>

      {keywordSet && (
        <ul className="grid grid-cols-2 gap-1 text-xs" aria-label="Ceklis kata kunci utama">
          {KEYWORD_CHECKS.map((item) => (
            <li key={item.id} className={missing.has(item.id) ? 'text-amber-700' : 'text-emerald-700'}>{missing.has(item.id) ? '○' : '✓'} {item.label}</li>
          ))}
        </ul>
      )}

      <div className="rounded-lg border border-zinc-200 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-500">Pratinjau Google</span>
          <span className="flex gap-1" role="group" aria-label="Perangkat pratinjau">
            {(['desktop', 'mobile'] as const).map((item) => (
              <button key={item} type="button" aria-pressed={device === item} onClick={() => setDevice(item)} className={`h-7 rounded px-2 text-xs ${device === item ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}>{item === 'desktop' ? 'Desktop' : 'HP'}</button>
            ))}
          </span>
        </div>
        <div className={device === 'mobile' ? 'max-w-[360px]' : 'max-w-[600px]'}>
          <p className="truncate text-xs text-zinc-600">carousely.ai.id › blog › {post.slug}</p>
          <p className={`text-[#1a0dab] ${device === 'mobile' ? 'line-clamp-2 text-base' : 'truncate text-lg'}`}>{title || 'Judul artikel'}</p>
          <p className={`text-sm text-zinc-600 ${device === 'mobile' ? 'line-clamp-3' : 'line-clamp-2'}`}>{post.metaDescription || 'Meta description tampil di sini.'}</p>
        </div>
      </div>

      <CheckList checks={blockers} tone="block" />
      <CheckList checks={shownWarnings} tone="warn" />
      {blockers.length === 0 && shownWarnings.length === 0 && <p className="text-sm text-emerald-700">✓ Semua cek SEO lulus.</p>}

      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-zinc-700">Lanjutan</summary>
        <div className="mt-2 space-y-3">
          <label className="block">
            <span className="font-medium text-zinc-700">Canonical (kosongkan untuk URL artikel ini)</span>
            <input value={post.canonicalUrl} onChange={(event) => set({ canonicalUrl: event.target.value.trim() })} placeholder="https://carousely.ai.id/…" className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={post.noindex} onChange={(event) => set({ noindex: event.target.checked })} className="mt-1" />
            <span><span className="font-medium text-rose-700">Noindex</span><span className="block text-xs text-rose-700">Artikel tidak akan muncul di Google dan tidak masuk sitemap/RSS.</span></span>
          </label>
        </div>
      </details>
    </section>
  )
}
