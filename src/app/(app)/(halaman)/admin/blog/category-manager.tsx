'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { CATEGORY_WORDS, categoryDescriptionOk } from '@/lib/blog-options'
import { slugDraft, slugify, wordCount } from '@/lib/blog-render'
import type { BlogCategory } from '@/lib/blog'
import { deleteCategoryAction, saveCategoryAction } from './actions'

const empty = { id: '', name: '', slug: '', description: '' }

/** Categories: name, slug and the 40–160-word description shown above the category's list (SPEC.md §1). */
export function CategoryManager({ categories }: { categories: BlogCategory[] }) {
  const router = useRouter()
  const [form, setForm] = useState(empty)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const words = wordCount(form.description)

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    start(async () => {
      const result = await saveCategoryAction({ id: form.id || undefined, name: form.name, slug: form.slug, description: form.description })
      if (!result.ok) return setError(result.error)
      setForm(empty)
      router.refresh()
    })
  }

  const remove = (category: BlogCategory) => {
    if (!window.confirm(`Hapus kategori "${category.name}"? Artikelnya jadi tanpa kategori.`)) return
    start(async () => {
      const result = await deleteCategoryAction(category.id)
      if (!result.ok) return setError(result.error)
      router.refresh()
    })
  }

  return (
    <section aria-labelledby="blog-categories" className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4">
      <h3 id="blog-categories" className="font-semibold text-zinc-900">Kategori</h3>
      <ul className="divide-y divide-zinc-100">
        {categories.map((category) => (
          <li key={category.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <span className="font-medium text-zinc-900">{category.name}</span>
            <span className="text-zinc-400">/blog/kategori/{category.slug}</span>
            {!categoryDescriptionOk(category.description) && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">Deskripsi {wordCount(category.description)} kata (perlu {CATEGORY_WORDS[0]}–{CATEGORY_WORDS[1]})</span>}
            <span className="ml-auto flex gap-2">
              <button type="button" className="text-indigo-600 hover:underline" onClick={() => setForm({ ...category })}>Ubah</button>
              <button type="button" className="text-rose-600 hover:underline" onClick={() => remove(category)} disabled={pending}>Hapus</button>
            </span>
          </li>
        ))}
        {categories.length === 0 && <li className="py-2 text-sm text-zinc-400">Belum ada kategori.</li>}
      </ul>
      <form onSubmit={submit} className="grid gap-3 border-t border-zinc-100 pt-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="font-medium text-zinc-700">Nama</span>
          <input required maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value, slug: form.id || form.slug ? form.slug : '' })} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
        </label>
        <label className="text-sm">
          <span className="font-medium text-zinc-700">Slug</span>
          <input maxLength={60} value={form.slug} placeholder={slugify(form.name)} onChange={(event) => setForm({ ...form, slug: slugDraft(event.target.value) })} onBlur={() => setForm({ ...form, slug: slugify(form.slug) })} className="mt-1 h-10 w-full rounded-lg border border-zinc-300 px-3" />
        </label>
        <label className="text-sm sm:col-span-2">
          <span className="font-medium text-zinc-700">Deskripsi (tampil di atas daftar kategori)</span>
          <textarea rows={4} maxLength={2000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2" />
          <span className={`text-xs ${categoryDescriptionOk(form.description) ? 'text-emerald-700' : 'text-amber-700'}`}>{words} kata · disarankan {CATEGORY_WORDS[0]}–{CATEGORY_WORDS[1]}</span>
        </label>
        {error && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{error}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button type="submit" disabled={pending} className="h-10 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white disabled:opacity-50">{form.id ? 'Simpan kategori' : 'Tambah kategori'}</button>
          {form.id && <button type="button" onClick={() => setForm(empty)} className="h-10 rounded-lg border border-zinc-300 px-4 text-sm">Batal</button>}
        </div>
      </form>
    </section>
  )
}
