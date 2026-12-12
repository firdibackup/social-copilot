'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { altProblem, type BlogCover, type BlogImageData } from '@/lib/blog-options'
import { AI_CAPTION } from '@/lib/blog-render'
import type { StockPhoto } from '@/lib/blog-stock'
import { generateImageAction, pickStockAction, searchStockAction } from '../actions'

type Tab = 'upload' | 'ai' | 'stock'
const STYLES = [
  { id: 'foto', label: 'Foto realistis' },
  { id: 'ilustrasi', label: 'Ilustrasi datar' },
  { id: '3d', label: '3D lembut' },
  { id: 'minimalis', label: 'Minimalis' },
] as const
const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif'
const MAX_BYTES = 10 * 1024 * 1024

/**
 * One dialog for every image, the cover included (SPEC.md §8): Unggah, Generate AI, Stok foto. Alt text comes first
 * and is required (≥5 characters, not a file name); an AI image's caption can be reworded, not emptied; a stock
 * photo's credit is filled in from the source and can't be removed.
 */
export function ImageDialog({ open, cover, stockReady, onClose, onDone }: {
  open: boolean
  cover: boolean
  stockReady: boolean
  onClose: () => void
  onDone: (image: BlogImageData | BlogCover) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState<Tab>('upload')
  const [alt, setAlt] = useState('')
  const [caption, setCaption] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [prompt, setPrompt] = useState('')
  const [style, setStyle] = useState<(typeof STYLES)[number]['id']>('foto')
  const [query, setQuery] = useState('')
  const [photos, setPhotos] = useState<StockPhoto[] | null>(null)
  const [chosen, setChosen] = useState<StockPhoto | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])


  const altBad = altProblem(alt, file?.name ?? '')
  const captionBad = tab === 'ai' && !caption.trim()

  const finish = (result: { ok: true; value: BlogImageData | BlogCover } | { ok: false; error: string }) => {
    if (!result.ok) return setError(result.error)
    onDone({ ...result.value, caption: tab === 'ai' ? caption.trim() || AI_CAPTION : caption.trim() })
    setFile(null)
    setPrompt('')
    setChosen(null)
    setAlt('')
    setCaption('')
  }

  const submit = () => {
    setError(null)
    if (altBad) return setError('Isi alt teks dulu: jelaskan isi gambar (minimal 5 karakter, bukan nama file).')
    if (captionBad) return setError('Keterangan gambar AI tidak boleh kosong.')
    start(async () => {
      if (tab === 'upload') {
        if (!file) return setError('Pilih file gambar.')
        if (file.size > MAX_BYTES) return setError('Gambar maksimal 10 MB.')
        const form = new FormData()
        form.set('file', file)
        form.set('alt', alt)
        form.set('caption', caption)
        if (cover) form.set('cover', '1')
        const response = await fetch('/api/admin/blog/image', { method: 'POST', body: form }).catch(() => null)
        const body = response ? await response.json().catch(() => null) : null
        return finish(body && typeof body.ok === 'boolean' ? body : { ok: false, error: 'Unggah gagal. Coba lagi.' })
      }
      if (tab === 'ai') return finish(await generateImageAction({ prompt, style, alt, cover }))
      if (!chosen) return setError('Pilih satu foto.')
      return finish(await pickStockAction(chosen.id, { alt, caption, cover }))
    })
  }

  const search = (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    start(async () => {
      const result = await searchStockAction(query)
      if (!result.ok) return setError(result.error)
      setPhotos(result.value)
      setChosen(null)
    })
  }

  const tabButton = (id: Tab, label: string) => (
    <button key={id} type="button" role="tab" aria-selected={tab === id} aria-controls={`image-tab-${id}`} id={`image-tab-button-${id}`} onClick={() => { setTab(id); setError(null); if (id === 'ai') setCaption((value) => value || AI_CAPTION) }}
      className={`h-10 rounded-lg px-3 text-sm font-medium ${tab === id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}>{label}</button>
  )

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="image-dialog-title" className="m-auto w-[min(760px,calc(100vw-24px))] rounded-2xl p-0 backdrop:bg-black/40">
      <div className="flex max-h-[min(88vh,820px)] flex-col">
        <header className="flex items-center justify-between border-b border-zinc-200 px-5 py-3">
          <h2 id="image-dialog-title" className="font-semibold text-zinc-900">{cover ? 'Gambar sampul' : 'Sisipkan gambar'}</h2>
          <button type="button" onClick={onClose} className="h-9 rounded-lg px-3 text-sm text-zinc-600 hover:bg-zinc-100" aria-label="Tutup">✕</button>
        </header>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <div role="tablist" aria-label="Sumber gambar" className="flex flex-wrap gap-1">
            {tabButton('upload', 'Unggah')}
            {tabButton('ai', 'Generate AI')}
            {tabButton('stock', 'Stok foto')}
          </div>

          {tab === 'upload' && (
            <div role="tabpanel" id="image-tab-upload" aria-labelledby="image-tab-button-upload" className="space-y-2">
              <label className="block text-sm">
                <span className="font-medium text-zinc-700">File (JPG, PNG, WebP, AVIF, maks. 10 MB)</span>
                <input type="file" accept={ACCEPT} onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" />
              </label>
              {file && <p className="text-xs text-zinc-500">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB. Dikompres ke WebP dan dibuat beberapa ukuran.</p>}
            </div>
          )}

          {tab === 'ai' && (
            <div role="tabpanel" id="image-tab-ai" aria-labelledby="image-tab-button-ai" className="space-y-3">
              <label className="block text-sm">
                <span className="font-medium text-zinc-700">Deskripsi gambar</span>
                <textarea rows={3} maxLength={600} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Contoh: meja kayu di kedai kopi dengan ponsel yang menampilkan carousel Instagram, cahaya pagi" className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2" />
              </label>
              <fieldset className="flex flex-wrap gap-2 text-sm">
                <legend className="mb-1 font-medium text-zinc-700">Gaya</legend>
                {STYLES.map((item) => (
                  <label key={item.id} className={`flex h-9 cursor-pointer items-center rounded-lg border px-3 ${style === item.id ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300'}`}>
                    <input type="radio" name="style" value={item.id} checked={style === item.id} onChange={() => setStyle(item.id)} className="sr-only" />{item.label}
                  </label>
                ))}
              </fieldset>
              <p className="text-xs text-zinc-500">Tanpa orang nyata, logo, atau merek pihak lain. Butuh sekitar 1 menit.</p>
            </div>
          )}

          {tab === 'stock' && (
            <div role="tabpanel" id="image-tab-stock" aria-labelledby="image-tab-button-stock" className="space-y-3">
              {!stockReady ? (
                <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Stok foto belum dikonfigurasi (kunci API Pexels belum diisi di server). Pakai Unggah atau Generate AI dulu.</p>
              ) : (
                <>
                  <form onSubmit={search} className="flex gap-2">
                    <label className="sr-only" htmlFor="stock-query">Cari foto</label>
                    <input id="stock-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari foto, mis. coffee shop, smartphone" className="h-10 min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 text-sm" />
                    <button type="submit" disabled={pending || query.trim().length < 2} className="h-10 rounded-lg border border-zinc-300 px-4 text-sm font-medium disabled:opacity-50">Cari</button>
                  </form>
                  {photos && photos.length === 0 && <p className="text-sm text-zinc-500">Tidak ada hasil. Coba kata lain (bahasa Inggris sering lebih banyak hasilnya).</p>}
                  {photos && photos.length > 0 && (
                    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {photos.map((photo) => (
                        <li key={photo.id}>
                          <button type="button" onClick={() => { setChosen(photo); if (!alt && photo.alt) setAlt(photo.alt) }} aria-pressed={chosen?.id === photo.id}
                            className={`block w-full overflow-hidden rounded-lg border-2 text-left ${chosen?.id === photo.id ? 'border-indigo-600' : 'border-transparent'}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- a remote thumbnail in an admin-only dialog */}
                            <img src={photo.thumb} alt={photo.alt || `Foto oleh ${photo.credit.name}`} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                            <span className="block truncate px-1 py-0.5 text-[11px] text-zinc-500">{photo.credit.name}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {chosen && <p className="text-xs text-zinc-600">Atribusi otomatis: Foto: {chosen.credit.name} / {chosen.credit.source}</p>}
                </>
              )}
            </div>
          )}

          <label className="block text-sm">
            <span className="font-medium text-zinc-700">Alt teks (wajib)</span>
            <input value={alt} maxLength={300} onChange={(event) => setAlt(event.target.value)} aria-invalid={alt !== '' && altBad} placeholder="Jelaskan isi gambar dalam konteks artikel" className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
            {alt !== '' && altBad && <span className="text-xs text-rose-700">Minimal 5 karakter dan bukan nama file.</span>}
          </label>
          <label className="block text-sm">
            <span className="font-medium text-zinc-700">Keterangan {tab === 'ai' ? '(wajib untuk gambar AI)' : '(opsional)'}</span>
            <input value={caption} maxLength={300} onChange={(event) => setCaption(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
          </label>
          {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-zinc-200 px-5 py-3">
          <button type="button" onClick={onClose} className="h-10 rounded-lg border border-zinc-300 px-4 text-sm">Batal</button>
          <button type="button" onClick={submit} disabled={pending || (tab === 'stock' && !stockReady)} className="h-10 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white disabled:opacity-50">
            {pending ? (tab === 'ai' ? 'Membuat gambar…' : 'Memproses…') : tab === 'ai' ? 'Buat gambar' : 'Pakai gambar'}
          </button>
        </footer>
      </div>
    </dialog>
  )
}
