'use client'

import { useTranslations } from 'next-intl'

import { useActionState, useRef, useState, useSyncExternalStore, type ChangeEvent, type MouseEvent } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { Notice } from '@/components/notice'
import { AUDIENCES, emailImageHtml, FREE_CONTACTS, insertBlock, MAX_SUBJECT, previewHtml, withUnsubscribe, type Audience } from '@/lib/email-campaign-options'
import type { EmailTemplate, EmailTemplateId } from '@/lib/email-templates'
import type { FormState } from '../actions'
import { BUTTON, CARD, CARD_TITLE, FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'
import { emailCampaignAction } from './actions'

const INITIAL: FormState = { error: null, success: null }
const DRAFT_KEY = 'carousely:admin-email-draft'

interface Draft {
  subject: string
  html: string
}

const watchStorage = (onChange: () => void) => {
  window.addEventListener('storage', onChange)
  return () => window.removeEventListener('storage', onChange)
}
const readDraftText = () => {
  try {
    return window.localStorage.getItem(DRAFT_KEY)
  } catch {
    return null
  }
}
function parseDraft(text: string | null): Draft | null {
  try {
    const value: unknown = JSON.parse(text ?? 'null')
    if (typeof value !== 'object' || value === null) return null
    const { subject, html } = value as Record<string, unknown>
    return typeof subject === 'string' && typeof html === 'string' && html.trim() ? { subject, html } : null
  } catch {
    return null
  }
}
function writeDraft(draft: Draft) {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // Storage blocked: the draft lasts until the page closes.
  }
}

/** Compose a promo email from a template, preview it, mail a test to yourself, then send it to one audience. */
export function CampaignForm({ templates, counts }: { templates: EmailTemplate[]; counts: Record<Audience, number> }) {
  const t = useTranslations('admin')
  const [state, action, pending] = useActionState(emailCampaignAction, INITIAL)
  const [templateId, setTemplateId] = useState<EmailTemplateId>(templates[0].id)
  const [subject, setSubject] = useState(templates[0].subject)
  const [html, setHtml] = useState(templates[0].html)
  const [audience, setAudience] = useState<Audience>('all')
  const [width, setWidth] = useState<'desktop' | 'mobile'>('desktop')
  const savedDraft = parseDraft(useSyncExternalStore(watchStorage, readDraftText, () => null))
  const [draftDismissed, setDraftDismissed] = useState(false)
  const htmlField = useRef<HTMLTextAreaElement>(null)
  /** Whether the admin has put the cursor in the HTML; until then an image goes after the greeting. */
  const cursorPlaced = useRef(false)
  const [imageAlt, setImageAlt] = useState('')
  const [imageLink, setImageLink] = useState('')
  const [uploading, setUploading] = useState(false)
  const [imageError, setImageError] = useState<string | null>(null)

  const template = templates.find((entry) => entry.id === templateId) ?? templates[0]
  const edited = subject !== template.subject || html !== template.html
  const showDraft = !draftDismissed && savedDraft !== null && (savedDraft.subject !== subject || savedDraft.html !== html)

  const change = (next: Draft) => {
    setSubject(next.subject)
    setHtml(next.html)
    writeDraft(next)
    setDraftDismissed(true)
  }

  async function pickTemplate(id: EmailTemplateId) {
    const next = templates.find((entry) => entry.id === id)
    if (!next || id === templateId) return
    if (edited && !(await confirmDialog({ title: t('email.replaceTitle'), description: t('email.replaceBody'), confirmLabel: t('email.replaceConfirm') }))) return
    setTemplateId(id)
    setSubject(next.subject)
    setHtml(next.html)
  }

  async function addImage(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setUploading(true)
    setImageError(null)
    try {
      const body = new FormData()
      body.set('file', file)
      const response = await fetch('/api/admin/email/image', { method: 'POST', body })
      const result = (await response.json().catch(() => null)) as { ok: true; value: { url: string } } | { ok: false; error: string } | null
      if (!result?.ok) {
        setImageError(result?.error ?? t('email.imageFailed'))
        return
      }
      const field = htmlField.current
      const placed = insertBlock(html, emailImageHtml({ url: result.value.url, alt: imageAlt, href: imageLink }), cursorPlaced.current && field ? field.selectionStart : null)
      change({ subject, html: placed.html })
      setImageAlt('')
      setImageLink('')
      requestAnimationFrame(() => {
        field?.focus()
        field?.setSelectionRange(placed.cursor, placed.cursor)
      })
    } catch {
      setImageError(t('email.imageFailed'))
    } finally {
      setUploading(false)
    }
  }

  async function confirmSend(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault()
    const button = event.currentTarget
    const ok = await confirmDialog({
      title: t('email.confirmTitle', { count: counts[audience] }),
      description: t('email.confirmBody', { subject, audience: t(`email.audiences.${audience}`) }),
      confirmLabel: t('email.confirmSend'),
    })
    if (ok) button.form?.requestSubmit(button)
  }

  return (
    <form action={action} className="grid gap-4 lg:grid-cols-2">
      <div className={CARD}>
        <div className="space-y-1">
          <h2 className={CARD_TITLE}>{t('email.composeTitle')}</h2>
          <p className={HINT}>{t('email.composeHint')}</p>
        </div>

        {showDraft && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
            <span className="mr-auto">{t('email.draftFound')}</span>
            <button type="button" className={BUTTON} onClick={() => change(savedDraft)}>{t('email.draftRestore')}</button>
            <button type="button" className={BUTTON} onClick={() => setDraftDismissed(true)}>{t('email.draftIgnore')}</button>
          </div>
        )}

        <label className={LABEL}>
          <span>{t('email.template')}</span>
          <select value={templateId} onChange={(event) => void pickTemplate(event.target.value as EmailTemplateId)} className={FIELD}>
            {templates.map((entry) => <option key={entry.id} value={entry.id}>{t(`email.templates.${entry.id}`)}</option>)}
          </select>
        </label>

        <label className={LABEL}>
          <span>{t('email.subject')}</span>
          <input
            name="subject"
            value={subject}
            onChange={(event) => change({ subject: event.target.value, html })}
            maxLength={MAX_SUBJECT}
            required
            className={FIELD}
          />
        </label>

        <label className={LABEL}>
          <span>{t('email.html')}</span>
          <textarea
            ref={htmlField}
            name="html"
            value={html}
            onFocus={() => { cursorPlaced.current = true }}
            onChange={(event) => change({ subject, html: event.target.value })}
            rows={18}
            spellCheck={false}
            required
            className={`${FIELD} font-mono text-xs leading-relaxed`}
          />
          <span className={HINT}>{t('email.htmlHint', { name: '{{{contact.first_name|Kak}}}', unsubscribe: '{{{RESEND_UNSUBSCRIBE_URL}}}' })}</span>
        </label>

        <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3">
          <legend className="px-1 text-sm font-medium text-zinc-900">{t('email.imageTitle')}</legend>
          <p className={HINT}>{t('email.imageHint')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>
              <span>{t('email.imageAlt')}</span>
              <input value={imageAlt} onChange={(event) => setImageAlt(event.target.value)} maxLength={200} placeholder={t('email.imageAltPlaceholder')} className={FIELD} />
            </label>
            <label className={LABEL}>
              <span>{t('email.imageLink')}</span>
              <input type="url" value={imageLink} onChange={(event) => setImageLink(event.target.value)} placeholder="https://carousely.ai.id/harga" className={FIELD} />
            </label>
          </div>
          <label className={`${BUTTON} cursor-pointer has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary`}>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading} onChange={(event) => void addImage(event)} className="sr-only" />
            {uploading ? t('email.imageUploading') : t('email.imageAdd')}
          </label>
          {imageError && <Notice tone="error">{imageError}</Notice>}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-zinc-900">{t('email.audience')}</legend>
          {AUDIENCES.map((entry) => (
            <label key={entry} className="flex items-center gap-2 text-sm text-zinc-800">
              <input type="radio" name="audience" value={entry} checked={audience === entry} onChange={() => setAudience(entry)} />
              <span>{t(`email.audiences.${entry}`)}</span>
              <span className="text-zinc-500">{t('email.people', { count: counts[entry] })}</span>
            </label>
          ))}
          {counts[audience] > FREE_CONTACTS && <Notice tone="warning">{t('email.overFree', { limit: FREE_CONTACTS })}</Notice>}
        </fieldset>

        {state.error && <Notice tone="error">{state.error}</Notice>}
        {state.success && <Notice tone="success">{state.success}</Notice>}

        <div className="flex flex-wrap gap-2">
          <button type="submit" name="intent" value="test" disabled={pending} className={BUTTON}>
            {t('email.sendTest')}
          </button>
          <button type="submit" name="intent" value="send" disabled={pending || counts[audience] === 0} onClick={confirmSend} className={PRIMARY_BUTTON}>
            {pending ? t('email.sending') : t('email.send', { count: counts[audience] })}
          </button>
        </div>
      </div>

      <div className={CARD}>
        <div className="flex items-center justify-between gap-2">
          <h2 className={CARD_TITLE}>{t('email.preview')}</h2>
          <div role="group" aria-label={t('email.previewWidth')} className="flex gap-1">
            {(['desktop', 'mobile'] as const).map((entry) => (
              <button
                key={entry}
                type="button"
                aria-pressed={width === entry}
                onClick={() => setWidth(entry)}
                className={`rounded-md px-2 py-1 text-xs font-medium ${width === entry ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}
              >
                {t(`email.widths.${entry}`)}
              </button>
            ))}
          </div>
        </div>
        <p className="truncate text-sm text-zinc-700"><span className="text-zinc-500">{t('email.subject')}:</span> {subject || '—'}</p>
        {/* sandbox="" runs no script and opens no link from pasted HTML. */}
        <iframe
          title={t('email.preview')}
          sandbox=""
          srcDoc={previewHtml(withUnsubscribe(html, t('email.unsubscribeLink')))}
          className={`mx-auto block h-[640px] rounded-lg border border-zinc-200 bg-white ${width === 'mobile' ? 'w-[375px] max-w-full' : 'w-full'}`}
        />
      </div>
    </form>
  )
}
