'use client'

import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import type { BlogCategory, BlogPost, PostVersion } from '@/lib/blog'
import {
  EXCERPT_MAX, publishBlockers, publishWarnings, toWib, parseWib, type BlogCover, type BlogImageData, type BlogPostInput, type Check, type OtherPost,
} from '@/lib/blog-options'
import { analyzeDoc, slugDraft, slugify, type DocNode } from '@/lib/blog-render'
import {
  archivePostAction, deleteDraftAction, publishPostAction, savePostAction, unpublishPostAction, versionAction, versionsAction,
} from '../actions'
import { BlogImage, Cta } from './blog-nodes'
import styles from './editor.module.css'
import { ImageDialog } from './image-dialog'
import { CheckList, SeoPanel } from './seo-panel'

export interface LinkTarget {
  title: string
  href: string
  group: string
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error'
const AUTOSAVE_DELAY = 2500
/** SPEC.md §7: autosave at least every 10 seconds while typing. */
const AUTOSAVE_MAX_WAIT = 10_000
const STATUS_LABEL = { draft: 'Draf', scheduled: 'Terjadwal', published: 'Terbit', archived: 'Arsip' } as const
const time = new Intl.DateTimeFormat('id-ID', { timeStyle: 'short', dateStyle: 'medium', timeZone: 'Asia/Jakarta' })

const imageAttrs = (image: BlogImageData) => ({
  src: image.src, alt: image.alt, caption: image.caption, width: image.width, height: image.height, widths: image.widths, bytes: image.bytes, kind: image.kind,
  credit: image.credit?.name ?? null, creditUrl: image.credit?.url ?? null, source: image.credit?.source ?? null, sourceUrl: image.credit?.sourceUrl ?? null, license: image.credit?.license ?? null,
})

function inputOf(post: BlogPost): BlogPostInput {
  return {
    title: post.title, slug: post.slug, seoTitle: post.seoTitle, metaDescription: post.metaDescription, excerpt: post.excerpt, focusKeyword: post.focusKeyword,
    keywords: post.keywords, content: post.content, cover: post.cover, categoryId: post.categoryId, tags: post.tags, noindex: post.noindex, canonicalUrl: post.canonicalUrl,
  }
}

/**
 * The blog editor: a writing column (title as H1, a simple toolbar, the document) and a side panel (publishing,
 * cover, category and tags, SEO). Drafts autosave; a live post saves only through "Perbarui", which runs the
 * publish checks again on the server.
 */
export function BlogEditor({ post, categories, others, targets, stockReady, storageOrigin }: {
  post: BlogPost
  categories: BlogCategory[]
  others: OtherPost[]
  targets: LinkTarget[]
  stockReady: boolean
  storageOrigin: string
}) {
  const router = useRouter()
  const [input, setInput] = useState<BlogPostInput>(() => inputOf(post))
  const [status, setStatus] = useState(post.status)
  const live = status === 'published' || status === 'scheduled'
  const [slugTouched, setSlugTouched] = useState(!post.slug.startsWith('draf-'))
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [savedAt, setSavedAt] = useState<Date>(post.updatedAt)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [serverBlockers, setServerBlockers] = useState<Check[]>([])
  const [schedule, setSchedule] = useState(post.status === 'scheduled' && post.publishedAt ? toWib(post.publishedAt) : '')
  const [scheduledLater, setScheduledLater] = useState(post.status === 'scheduled')
  const changeSchedule = (value: string) => {
    setSchedule(value)
    const when = value ? parseWib(value) : null
    setScheduledLater(Boolean(when && when.getTime() > Date.now()))
  }
  const [contentUpdate, setContentUpdate] = useState(false)
  const [imageDialog, setImageDialog] = useState<'insert' | 'cover' | null>(null)
  const [linkOpen, setLinkOpen] = useState(false)
  const [ctaOpen, setCtaOpen] = useState(false)
  const [versions, setVersions] = useState<PostVersion[] | null>(null)
  const [pending, start] = useTransition()
  const firstDirty = useRef<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(input)
  useEffect(() => { latest.current = input }, [input])

  const set = useCallback((patch: Partial<BlogPostInput>) => {
    setInput((current) => ({ ...current, ...patch }))
    setSaveState('dirty')
  }, [])

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: null, target: null } },
      }),
      Placeholder.configure({ placeholder: 'Mulai menulis… Pakai H2 untuk bagian utama, H3 untuk sub-bagian.' }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      BlogImage,
      Cta,
    ],
    content: post.content as object,
    editorProps: { attributes: { class: styles.prose, 'aria-label': 'Isi artikel', 'aria-multiline': 'true', role: 'textbox' } },
    // ProseMirror keeps node attrs in prototype-less objects, which a server action receives as opaque references
    // (heading levels and image attrs were lost); a JSON round trip makes them plain.
    onUpdate: ({ editor: current }) => set({ content: JSON.parse(JSON.stringify(current.getJSON())) as DocNode }),
  })

  // Slug follows the title until edited by hand or the post has gone out.
  const autoSlug = !slugTouched && status === 'draft'
  const setTitle = (title: string) => set({ title, ...(autoSlug && slugify(title) ? { slug: slugify(title) } : {}) })

  const analysis = useMemo(() => analyzeDoc(input.content, { storageOrigin }), [input.content, storageOrigin])
  const blockers = useMemo(() => publishBlockers(input, analysis), [input, analysis])
  const warnings = useMemo(() => publishWarnings(input, analysis, others, post.id), [input, analysis, others, post.id])

  const save = useCallback(async (keepVersion = false) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    firstDirty.current = null
    setSaveState('saving')
    const result = await savePostAction(post.id, latest.current, { keepVersion })
    if (!result.ok) {
      setSaveState('error')
      setMessage({ tone: 'error', text: result.error })
      return false
    }
    setSaveState((state) => (state === 'saving' ? 'saved' : state))
    setSavedAt(new Date(result.value.updatedAt))
    return true
  }, [post.id])

  // Autosave drafts: 2.5 s after the last change, and at least every 10 s while typing.
  useEffect(() => {
    if (saveState !== 'dirty' || live) return
    const now = Date.now()
    firstDirty.current ??= now
    if (timer.current) clearTimeout(timer.current)
    const wait = Math.max(0, Math.min(AUTOSAVE_DELAY, AUTOSAVE_MAX_WAIT - (now - firstDirty.current)))
    timer.current = setTimeout(() => { void save() }, wait)
  }, [input, saveState, live, save])

  // Unsaved edits to a live post would be lost on leaving.
  useEffect(() => {
    if (saveState !== 'dirty' && saveState !== 'saving') return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveState])

  const publish = () => {
    setMessage(null)
    const when = schedule ? parseWib(schedule) : null
    if (schedule && !when) return setMessage({ tone: 'error', text: 'Waktu terbit tidak valid.' })
    start(async () => {
      const result = await publishPostAction(post.id, latest.current, when && when.getTime() > Date.now() ? schedule : null, contentUpdate)
      if (!result.ok) return setMessage({ tone: 'error', text: result.error })
      setServerBlockers(result.value.blockers)
      if (result.value.blockers.length > 0) return setMessage({ tone: 'error', text: 'Belum bisa terbit. Perbaiki yang ditandai merah.' })
      const scheduled = Boolean(when && when.getTime() > Date.now())
      setStatus(scheduled ? 'scheduled' : 'published')
      setSaveState('saved')
      setSavedAt(new Date())
      setContentUpdate(false)
      setMessage({ tone: 'ok', text: scheduled ? `Terjadwal ${time.format(when!)} WIB.` : live ? 'Artikel diperbarui.' : 'Artikel terbit.' })
      router.refresh()
    })
  }

  const unpublish = () => {
    if (!window.confirm('Tarik artikel ini jadi draf? URL-nya akan 404 sampai diterbitkan lagi.')) return
    start(async () => {
      const result = await unpublishPostAction(post.id)
      if (!result.ok) return setMessage({ tone: 'error', text: result.error })
      setStatus('draft')
      changeSchedule('')
      setMessage({ tone: 'ok', text: 'Artikel kembali jadi draf.' })
    })
  }

  const archive = () => {
    const target = window.prompt('Arsipkan artikel. Isi URL pengganti untuk redirect 301 (mis. /blog atau /blog/artikel-lain), atau kosongkan untuk 410 (dihapus permanen).', '/blog')
    if (target === null) return
    start(async () => {
      const result = await archivePostAction(post.id, target.trim() || null)
      if (!result.ok) return setMessage({ tone: 'error', text: result.error })
      setStatus('archived')
      setMessage({ tone: 'ok', text: target.trim() ? `Diarsipkan, 301 ke ${target.trim()}.` : 'Diarsipkan, URL menjawab 410.' })
    })
  }

  const remove = () => {
    if (!window.confirm('Hapus draf ini selamanya?')) return
    start(async () => {
      const result = await deleteDraftAction(post.id)
      if (!result.ok) return setMessage({ tone: 'error', text: result.error })
      router.push('/admin/blog')
    })
  }

  const openVersions = () => {
    start(async () => {
      const result = await versionsAction(post.id)
      if (result.ok) setVersions(result.value)
      else setMessage({ tone: 'error', text: result.error })
    })
  }

  const restore = (version: PostVersion) => {
    if (!window.confirm(`Pulihkan versi ${time.format(version.createdAt)}? Isi sekarang diganti (versi sekarang tetap tersimpan di riwayat).`)) return
    start(async () => {
      if (!live) await save(true)
      const result = await versionAction(post.id, version.id)
      if (!result.ok) return setMessage({ tone: 'error', text: result.error })
      setInput(result.value)
      editor?.commands.setContent(result.value.content as object)
      setSaveState('dirty')
      setVersions(null)
      setMessage({ tone: 'ok', text: 'Versi dipulihkan. Periksa lalu simpan.' })
    })
  }

  const onImage = (image: BlogImageData | BlogCover) => {
    if (imageDialog === 'cover') set({ cover: image as BlogCover })
    else editor?.chain().focus().insertBlogImage(imageAttrs(image)).run()
    setImageDialog(null)
  }

  const allBlockers = blockers.length > 0 ? blockers : serverBlockers
  const publishLabel = live ? (scheduledLater ? 'Simpan jadwal' : 'Perbarui') : scheduledLater ? 'Jadwalkan' : 'Terbitkan'
  const saveLabel = { saved: `Tersimpan ${time.format(savedAt)}`, dirty: live ? 'Perubahan belum disimpan' : 'Menyimpan sebentar lagi…', saving: 'Menyimpan…', error: 'Gagal menyimpan' }[saveState]

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link href="/admin/blog" className="text-zinc-500 hover:text-zinc-900">← Semua artikel</Link>
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700">{STATUS_LABEL[status]}</span>
          <span role="status" aria-live="polite" className={`text-xs ${saveState === 'error' ? 'text-rose-700' : 'text-zinc-500'}`}>{saveLabel}</span>
          <span className="ml-auto flex gap-2">
            {!live && <button type="button" onClick={() => start(async () => { await save(true) })} disabled={pending} className="h-9 rounded-lg border border-zinc-300 px-3 text-sm">Simpan</button>}
            <a href={`/admin/blog/${post.id}/pratinjau`} target="_blank" rel="noopener" onClick={() => { if (!live && saveState !== 'saved') void save() }} className="inline-flex h-9 items-center rounded-lg border border-zinc-300 px-3 text-sm">Pratinjau</a>
          </span>
        </div>

        <label className="sr-only" htmlFor="post-title">Judul</label>
        <textarea id="post-title" rows={1} value={input.title} maxLength={200} onChange={(event) => setTitle(event.target.value.replace(/\n/g, ' '))} placeholder="Judul artikel (H1)"
          className="w-full resize-none border-0 bg-transparent text-3xl font-semibold tracking-tight text-zinc-900 [field-sizing:content] placeholder:text-zinc-300 focus:outline-none" />

        <Toolbar editor={editor} onImage={() => setImageDialog('insert')} onLink={() => setLinkOpen(true)} onCta={() => setCtaOpen(true)} />
        <div className="rounded-xl border border-zinc-200 bg-white">
          <EditorContent editor={editor} />
        </div>
        <p className="text-xs text-zinc-500">{analysis.words} kata · {analysis.headings.length} heading · {analysis.images.length} gambar · {analysis.links.filter((link) => link.internal).length} link internal</p>
      </div>

      <aside className="min-w-0 space-y-6 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pr-1" aria-label="Pengaturan artikel">
        <section aria-labelledby="publish-heading" className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4">
          <h3 id="publish-heading" className="font-semibold text-zinc-900">Terbit</h3>
          <label className="block text-sm">
            <span className="font-medium text-zinc-700">Jadwal terbit (WIB, kosongkan = sekarang)</span>
            <input type="datetime-local" value={schedule} onChange={(event) => changeSchedule(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
          </label>
          {status === 'published' && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={contentUpdate} onChange={(event) => setContentUpdate(event.target.checked)} className="mt-1" />
              <span>Pembaruan isi <span className="block text-xs text-zinc-500">Centang bila isi berubah berarti (tanggal &quot;Diperbarui&quot; ikut berubah). Jangan untuk perbaikan typo.</span></span>
            </label>
          )}
          <CheckList checks={allBlockers} tone="block" />
          <button type="button" onClick={publish} disabled={pending || allBlockers.length > 0} title={allBlockers.length > 0 ? 'Perbaiki yang ditandai merah dulu' : undefined}
            className="h-11 w-full rounded-lg bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">{pending ? 'Memproses…' : publishLabel}</button>
          {message && <p role={message.tone === 'error' ? 'alert' : 'status'} className={`text-sm ${message.tone === 'error' ? 'text-rose-700' : 'text-emerald-700'}`}>{message.text}</p>}
          <div className="flex flex-wrap gap-3 text-sm">
            {live && <button type="button" onClick={unpublish} className="text-zinc-600 underline">Tarik jadi draf</button>}
            {(status === 'published' || status === 'archived') && <button type="button" onClick={archive} className="text-rose-700 underline">Arsipkan</button>}
            {status === 'draft' && <button type="button" onClick={remove} className="text-rose-700 underline">Hapus draf</button>}
            <button type="button" onClick={openVersions} className="text-zinc-600 underline">Riwayat versi</button>
            {status === 'published' && <a href={`/blog/${input.slug}`} target="_blank" rel="noopener" className="text-indigo-600 underline">Lihat artikel</a>}
          </div>
          {versions && (
            <div className="rounded-lg border border-zinc-200 p-2">
              <p className="mb-1 text-xs font-medium text-zinc-500">Versi tersimpan ({versions.length})</p>
              {versions.length === 0 ? <p className="text-xs text-zinc-400">Belum ada versi.</p> : (
                <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
                  {versions.map((version) => (
                    <li key={version.id} className="flex items-center gap-2">
                      <span className="flex-1 truncate">{time.format(version.createdAt)} · {version.words} kata</span>
                      <button type="button" onClick={() => restore(version)} className="text-indigo-600 underline">Pulihkan</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <section aria-labelledby="cover-heading" className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4">
          <h3 id="cover-heading" className="font-semibold text-zinc-900">Sampul</h3>
          {input.cover ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- a stored blog image, previewed as stored */}
              <img src={input.cover.src} alt={input.cover.alt} className="aspect-video w-full rounded-lg object-cover" />
              <label className="block text-sm">
                <span className="font-medium text-zinc-700">Alt sampul (wajib)</span>
                <input value={input.cover.alt} maxLength={300} onChange={(event) => set({ cover: { ...input.cover!, alt: event.target.value } })} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
              </label>
              {input.cover.credit && <p className="text-xs text-zinc-500">Foto: {input.cover.credit.name} / {input.cover.credit.source}</p>}
            </>
          ) : <p className="text-sm text-zinc-500">Belum ada sampul. Dipakai juga untuk pratinjau tautan (1200×630).</p>}
          <button type="button" onClick={() => setImageDialog('cover')} className="h-10 w-full rounded-lg border border-zinc-300 text-sm font-medium">{input.cover ? 'Ganti sampul' : 'Pilih sampul'}</button>
        </section>

        <section aria-labelledby="meta-heading" className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4">
          <h3 id="meta-heading" className="font-semibold text-zinc-900">Artikel</h3>
          <label className="block text-sm">
            <span className="font-medium text-zinc-700">Slug</span>
            <span className="mt-1 flex items-center rounded-lg border border-zinc-300 px-3">
              <span className="text-zinc-400">/blog/</span>
              <input value={input.slug} maxLength={60} onChange={(event) => { setSlugTouched(true); set({ slug: slugDraft(event.target.value) }) }} onBlur={() => { if (slugify(input.slug) !== input.slug) set({ slug: slugify(input.slug) }) }} className="h-10 min-w-0 flex-1 border-0 bg-transparent focus:outline-none" />
            </span>
            {status === 'published' && <span className="text-xs text-zinc-500">Mengubah slug artikel terbit membuat redirect 301 otomatis dari URL lama.</span>}
          </label>
          <label className="block text-sm">
            <span className="font-medium text-zinc-700">Kategori</span>
            <select value={input.categoryId ?? ''} onChange={(event) => set({ categoryId: event.target.value || null })} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-2">
              <option value="">Pilih kategori…</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
            {categories.length === 0 && <span className="text-xs text-amber-700">Belum ada kategori. Tambahkan di halaman daftar Blog.</span>}
          </label>
          <label className="block text-sm">
            <span className="font-medium text-zinc-700">Tag internal (maks. 8, pisahkan koma; tidak tampil publik)</span>
            <input defaultValue={input.tags.join(', ')} onBlur={(event) => set({ tags: event.target.value.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean).slice(0, 8) })} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
          </label>
          <label className="block text-sm">
            <span className="flex justify-between font-medium text-zinc-700">Ringkasan (kartu dan RSS) <span className="text-xs text-zinc-500">{input.excerpt.length}/{EXCERPT_MAX}</span></span>
            <textarea rows={3} maxLength={EXCERPT_MAX} value={input.excerpt} onChange={(event) => set({ excerpt: event.target.value })} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2" />
          </label>
        </section>

        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <SeoPanel post={input} set={set} blockers={blockers} warnings={warnings} keywordSet={Boolean(input.focusKeyword.trim())} />
        </div>
      </aside>

      <ImageDialog open={imageDialog !== null} cover={imageDialog === 'cover'} stockReady={stockReady} onClose={() => setImageDialog(null)} onDone={onImage} />
      {editor && linkOpen && <LinkDialog editor={editor} targets={targets} onClose={() => setLinkOpen(false)} />}
      {editor && ctaOpen && <CtaDialog editor={editor} slug={input.slug} onClose={() => setCtaOpen(false)} />}
    </div>
  )
}

function ToolButton({ label, active, onClick, children, disabled }: { label: string; active?: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active} onClick={onClick} disabled={disabled}
      className={`flex h-9 min-w-9 items-center justify-center rounded-md px-2 text-sm font-medium disabled:opacity-40 ${active ? 'bg-zinc-900 text-white' : 'text-zinc-700 hover:bg-zinc-100'}`}>{children}</button>
  )
}

/** Paragraph, H2/H3 only (the title is the H1), marks, lists, quote, link, image, CTA, table, undo. */
function Toolbar({ editor, onImage, onLink, onCta }: { editor: Editor | null; onImage: () => void; onLink: () => void; onCta: () => void }) {
  // Read the `editor` prop, not the snapshot's: with immediatelyRender off the editor arrives after the first render, and the
  // snapshot keeps its cached `editor: null` until the first transaction, so the toolbar stayed hidden until the body was clicked.
  const state = useEditorState({
    editor,
    selector: () => editor ? ({
      h2: editor.isActive('heading', { level: 2 }), h3: editor.isActive('heading', { level: 3 }), bold: editor.isActive('bold'), italic: editor.isActive('italic'),
      bullet: editor.isActive('bulletList'), ordered: editor.isActive('orderedList'), quote: editor.isActive('blockquote'), link: editor.isActive('link'),
      table: editor.isActive('table'), image: editor.isActive('blogImage'), canUndo: editor.can().undo(), canRedo: editor.can().redo(),
    }) : null,
  })
  if (!editor || !state) return <div className="h-11" />
  const chain = () => editor.chain().focus()
  const editImage = () => {
    const attrs = editor.getAttributes('blogImage')
    const alt = window.prompt('Alt teks gambar (wajib, min. 5 karakter):', attrs.alt ?? '')
    if (alt === null) return
    const caption = window.prompt(attrs.kind === 'ai' ? 'Keterangan (gambar AI, tidak boleh kosong):' : 'Keterangan (opsional):', attrs.caption ?? '')
    if (caption === null) return
    editor.chain().focus().updateAttributes('blogImage', { alt: alt.trim(), caption: attrs.kind === 'ai' && !caption.trim() ? 'Ilustrasi dibuat dengan AI' : caption.trim() }).run()
  }

  return (
    <div role="toolbar" aria-label="Format teks" className="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 rounded-xl border border-zinc-200 bg-white/95 p-1 backdrop-blur">
      <ToolButton label="Paragraf" active={!state.h2 && !state.h3} onClick={() => chain().setParagraph().run()}>¶</ToolButton>
      <ToolButton label="Heading 2" active={state.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>H2</ToolButton>
      <ToolButton label="Heading 3" active={state.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>H3</ToolButton>
      <span className="mx-1 h-6 w-px bg-zinc-200" aria-hidden="true" />
      <ToolButton label="Tebal" active={state.bold} onClick={() => chain().toggleBold().run()}><b>B</b></ToolButton>
      <ToolButton label="Miring" active={state.italic} onClick={() => chain().toggleItalic().run()}><i>I</i></ToolButton>
      <ToolButton label="Link" active={state.link} onClick={onLink}>🔗</ToolButton>
      <span className="mx-1 h-6 w-px bg-zinc-200" aria-hidden="true" />
      <ToolButton label="Daftar berbutir" active={state.bullet} onClick={() => chain().toggleBulletList().run()}>• ≡</ToolButton>
      <ToolButton label="Daftar bernomor" active={state.ordered} onClick={() => chain().toggleOrderedList().run()}>1.</ToolButton>
      <ToolButton label="Kutipan" active={state.quote} onClick={() => chain().toggleBlockquote().run()}>❝</ToolButton>
      <span className="mx-1 h-6 w-px bg-zinc-200" aria-hidden="true" />
      <ToolButton label="Sisipkan gambar" onClick={onImage}>🖼 Gambar</ToolButton>
      {state.image && <ToolButton label="Ubah alt dan keterangan gambar" onClick={editImage}>Alt</ToolButton>}
      <ToolButton label="Sisipkan CTA" onClick={onCta}>CTA</ToolButton>
      <ToolButton label="Sisipkan tabel" active={state.table} onClick={() => (state.table ? undefined : chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}>Tabel</ToolButton>
      {state.table && <>
        <ToolButton label="Tambah baris" onClick={() => chain().addRowAfter().run()}>+Baris</ToolButton>
        <ToolButton label="Tambah kolom" onClick={() => chain().addColumnAfter().run()}>+Kolom</ToolButton>
        <ToolButton label="Hapus baris" onClick={() => chain().deleteRow().run()}>−Baris</ToolButton>
        <ToolButton label="Hapus tabel" onClick={() => chain().deleteTable().run()}>✕Tabel</ToolButton>
      </>}
      <ToolButton label="Garis pemisah" onClick={() => chain().setHorizontalRule().run()}>―</ToolButton>
      <span className="ml-auto flex">
        <ToolButton label="Urungkan" disabled={!state.canUndo} onClick={() => chain().undo().run()}>↶</ToolButton>
        <ToolButton label="Ulangi" disabled={!state.canRedo} onClick={() => chain().redo().run()}>↷</ToolButton>
      </span>
    </div>
  )
}

/** A <dialog> shown as a modal while mounted (focus trap and Esc come with it). */
function useModal() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current
    if (element && !element.open) element.showModal()
  }, [])
  return ref
}

/** A link: search the site's pages, guide articles and blog posts (saved as relative paths), or paste a URL. */
function LinkDialog({ editor, targets, onClose }: { editor: Editor; targets: LinkTarget[]; onClose: () => void }) {
  const ref = useModal()
  const [href, setHref] = useState<string>(() => editor.getAttributes('link').href ?? '')
  const [query, setQuery] = useState('')
  const [sponsored, setSponsored] = useState(() => String(editor.getAttributes('link').rel ?? '').includes('sponsored'))

  const matches = query.trim() ? targets.filter((target) => target.title.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8) : targets.slice(0, 6)
  const apply = () => {
    const value = href.trim()
    if (!value) editor.chain().focus().extendMarkRange('link').unsetLink().run()
    else editor.chain().focus().extendMarkRange('link').setLink({ href: value.replace(/^https?:\/\/carousely\.ai\.id(?=\/)/, ''), rel: sponsored ? 'sponsored' : null }).run()
    onClose()
  }

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="link-dialog-title" className="m-auto w-[min(520px,calc(100vw-24px))] rounded-2xl p-0 backdrop:bg-black/40">
      <div className="space-y-3 p-5">
        <h2 id="link-dialog-title" className="font-semibold text-zinc-900">Link</h2>
        <label className="block text-sm">
          <span className="font-medium text-zinc-700">Cari halaman, panduan, atau artikel</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="mis. jadwal, carousel" className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
        </label>
        <ul className="max-h-48 space-y-1 overflow-y-auto">
          {matches.map((target) => (
            <li key={target.href}>
              <button type="button" onClick={() => setHref(target.href)} className={`w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-zinc-100 ${href === target.href ? 'bg-indigo-50' : ''}`}>
                <span className="text-xs text-zinc-400">{target.group}</span> {target.title} <span className="text-xs text-zinc-400">{target.href}</span>
              </button>
            </li>
          ))}
        </ul>
        <label className="block text-sm">
          <span className="font-medium text-zinc-700">URL</span>
          <input value={href} onChange={(event) => setHref(event.target.value)} placeholder="/panduan/… atau https://sumber.com/…" className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={sponsored} onChange={(event) => setSponsored(event.target.checked)} />
          Link berbayar atau afiliasi (rel=&quot;sponsored&quot;)
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 rounded-lg border border-zinc-300 px-4 text-sm">Batal</button>
          <button type="button" onClick={apply} className="h-10 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white">{href.trim() ? 'Pasang link' : 'Hapus link'}</button>
        </div>
      </div>
    </dialog>
  )
}

/** The sign-up box inside an article; the button goes to a site path, by default sign-up tagged with this post. */
function CtaDialog({ editor, slug, onClose }: { editor: Editor; slug: string; onClose: () => void }) {
  const ref = useModal()
  const [form, setForm] = useState(() => {
    const attrs = editor.isActive('cta') ? editor.getAttributes('cta') : {}
    return {
      title: String(attrs.title ?? 'Bikin carousel lebih cepat'),
      text: String(attrs.text ?? 'Carousely membantu dari ide, desain, sampai jadwal posting.'),
      label: String(attrs.label ?? 'Coba Carousely gratis'),
      href: String(attrs.href ?? `/daftar?ref=blog-${slug}`),
    }
  })
  const apply = () => {
    if (!form.href.startsWith('/')) return
    if (editor.isActive('cta')) editor.chain().focus().updateAttributes('cta', form).run()
    else editor.chain().focus().insertCta(form).run()
    onClose()
  }
  const field = (key: keyof typeof form, label: string, max: number) => (
    <label className="block text-sm">
      <span className="font-medium text-zinc-700">{label}</span>
      <input value={form[key]} maxLength={max} onChange={(event) => setForm({ ...form, [key]: event.target.value })} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
    </label>
  )
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="cta-dialog-title" className="m-auto w-[min(480px,calc(100vw-24px))] rounded-2xl p-0 backdrop:bg-black/40">
      <div className="space-y-3 p-5">
        <h2 id="cta-dialog-title" className="font-semibold text-zinc-900">Blok CTA</h2>
        {field('title', 'Judul', 120)}
        {field('text', 'Teks', 300)}
        {field('label', 'Teks tombol', 60)}
        {field('href', 'Tujuan (path situs, mis. /daftar)', 300)}
        {!form.href.startsWith('/') && <p className="text-xs text-rose-700">Tujuan harus path di situs ini, diawali /.</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 rounded-lg border border-zinc-300 px-4 text-sm">Batal</button>
          <button type="button" onClick={apply} className="h-10 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white">Simpan CTA</button>
        </div>
      </div>
    </dialog>
  )
}
