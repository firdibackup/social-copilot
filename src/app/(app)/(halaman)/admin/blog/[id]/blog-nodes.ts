import { mergeAttributes, Node } from '@tiptap/react'

/** Attributes the editor keeps on a value, read back as they were written (no HTML parsing of our own data). */
const plain = (names: string[]) => Object.fromEntries(names.map((name) => [name, { default: null, rendered: false }]))

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    blogImage: { insertBlogImage: (attrs: Record<string, unknown>) => ReturnType }
    cta: { insertCta: (attrs: Record<string, unknown>) => ReturnType }
  }
}

/**
 * An article image: always the dialog's (stored WebP or stock photo), with alt, caption and source credit. In the
 * editor it shows as the picture with its caption; the public page renders it through blog-render.ts.
 */
export const BlogImage = Node.create({
  name: 'blogImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return plain(['src', 'alt', 'caption', 'width', 'height', 'widths', 'bytes', 'kind', 'credit', 'creditUrl', 'source', 'sourceUrl', 'license'])
  },
  parseHTML() {
    return [{ tag: 'figure[data-blog-image]' }]
  },
  renderHTML({ node }) {
    const { src, alt, caption, credit, source, kind } = node.attrs as Record<string, string | null>
    const text = [caption || (kind === 'ai' ? 'Ilustrasi dibuat dengan AI' : ''), credit ? `Foto: ${credit}${source ? ` / ${source}` : ''}` : ''].filter(Boolean).join(' ')
    return ['figure', { 'data-blog-image': '', class: 'blog-editor-figure' }, ['img', { src: src ?? '', alt: alt ?? '', loading: 'lazy' }], ['figcaption', {}, text || (alt ? '' : '⚠ Alt teks belum diisi')]]
  },
  addCommands() {
    return {
      insertBlogImage: (attrs) => ({ commands }) => commands.insertContent({ type: this.name, attrs }),
    }
  },
})

/** The sign-up box inside an article: a title, a line, and a button to a site path. */
export const Cta = Node.create({
  name: 'cta',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return plain(['title', 'text', 'label', 'href'])
  },
  parseHTML() {
    return [{ tag: 'aside[data-cta]' }]
  },
  renderHTML({ node, HTMLAttributes }) {
    const { title, text, label, href } = node.attrs as Record<string, string | null>
    return ['aside', mergeAttributes(HTMLAttributes, { 'data-cta': '', class: 'blog-editor-cta' }), ['strong', {}, title || 'CTA'], ['p', {}, text || ''], ['span', {}, `${label || 'Coba Carousely gratis'} → ${href || '/daftar'}`]]
  },
  addCommands() {
    return {
      insertCta: (attrs) => ({ commands }) => commands.insertContent({ type: this.name, attrs }),
    }
  },
})
