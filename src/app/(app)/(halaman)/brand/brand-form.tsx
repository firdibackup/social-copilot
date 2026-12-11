'use client'

import { useLocale, useTranslations } from 'next-intl'

import { ImagePlus, Plus, Sparkles, X } from 'lucide-react'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { FontPreview, FontSelect } from '@/components/design-style-picker'
import { PackShowcase } from '@/components/pack-showcase'
import { ExternalImage, MediaImage } from '@/components/media-image'
import { Notice } from '@/components/notice'
import { useStorageFull } from '@/components/storage-full'
import { CONTENT_LANGUAGES, type ContentLanguage } from '@/lib/ai-language'
import { MAX_IMAGE_BYTES } from '@/lib/image'
import { LOGO_POSITIONS, LOGO_SIZES, logoBox, type LogoPlacement } from '@/lib/logo-options'
import {
  BRAND_TEXT_LIMITS,
  COLOR_ROLES,
  MAX_COLORS,
  type BrandColor,
  type BrandFields,
  type BrandKit,
  type BrandReference,
  type BrandTextField,
  type ColorRole,
} from '@/lib/brand-options'
import {
  ACCOUNT_KINDS,
  DEFAULT_BODY_FONT,
  DEFAULT_HEADING_FONT,
  designStyleOf,
  isAccountKind,
  type AccountKind,
  isDesignStyle,
} from '@/lib/design-styles'
import {
  analyzeProfileAction,
  analyzeVisualAction,
  logoFromUrlAction,
  removeLogoAction,
  saveBrandAction,
  saveContentLanguageAction,
  saveLogoPlacementAction,
  uploadLogoAction,
  type ProfileResult,
  type VisualResult,
  type WebsiteSuggestions,
} from './actions'
import { useBrandTab } from './brand-tabs'

export const LABEL = 'block space-y-1 text-sm font-medium text-zinc-900'
export const FIELD =
  'block w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm font-normal text-zinc-900 focus:border-zinc-400 focus:outline-none'
export const PRIMARY_BUTTON =
  'inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50'
export const BUTTON =
  'inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50'
export const CARD = 'space-y-4 rounded-xl border border-zinc-200 bg-white p-5'
export const FAILED = 'Gagal menghubungi server. Coba lagi.'
/** Fields the AI filled that the owner hasn't saved yet. */
const SUGGESTED = 'border-amber-300 bg-amber-50/40'
const LOGO_TYPES = 'image/png,image/jpeg,image/webp'

/** The editable part of the kit; the logo has its own actions. */
function fieldsOf(kit: BrandKit): BrandFields {
  const fields: Partial<BrandKit> = { ...kit }
  delete fields.logoUrl
  delete fields.syncStatus
  delete fields.strategy
  return fields as BrandFields
}
interface BrandFormProps {
  kit: BrandKit
  references: BrandReference[]
  instagramUsername: string | null
  visualLimit: number
}

export function BrandForm({ kit, references, instagramUsername, visualLimit }: BrandFormProps) {
  const t = useTranslations('brand')
  const [fields, setFields] = useState<BrandFields>(() => fieldsOf(kit))
  const [saved, setSaved] = useState<BrandFields>(() => fieldsOf(kit))
  const [suggested, setSuggested] = useState<ReadonlySet<BrandTextField>>(new Set())
  const [website, setWebsite] = useState<WebsiteSuggestions | null>(null)
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  const dirty = JSON.stringify(fields) !== JSON.stringify(saved)

  function update<K extends keyof BrandFields>(field: K, value: BrandFields[K]) {
    setFields((previous) => ({ ...previous, [field]: value }))
    setResult(null)
    if (field !== 'colors') {
      setSuggested((previous) => new Set([...previous].filter((name) => name !== field)))
    }
  }

  /** AI output fills only fields it has something new for, and marks them until the owner saves. */
  function applyDraft(draft: Partial<Record<BrandTextField, string>>) {
    const changed = (Object.entries(draft) as [BrandTextField, string][]).filter(
      ([field, value]) => value && value !== fields[field],
    )
    setFields((previous) => ({ ...previous, ...Object.fromEntries(changed) }))
    setSuggested((previous) => new Set([...previous, ...changed.map(([field]) => field)]))
    setResult(null)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    const failure = await saveBrandAction(fields).catch(() => t('shared.failed'))
    setPending(false)
    if (failure) {
      setResult({ ok: false, message: failure })
      return
    }
    setSaved(fields)
    setSuggested(new Set())
    setResult({ ok: true, message: t('brandForm.text1') })
  }

  const text = (field: BrandTextField, options: { rows?: number; placeholder?: string; hint?: string } = {}) => (
    <TextField
      field={field}
      value={fields[field]}
      suggested={suggested.has(field)}
      onChange={(value) => update(field, value)}
      {...options}
    />
  )

  const tab = useBrandTab()
  // The design references have their own tab; the form (one save for both of its tabs) waits hidden there.
  return (
    <form onSubmit={save} hidden={tab === 'referensi'} className="space-y-6">
      <div hidden={tab !== 'strategi'} className="space-y-6">
      <AnalysisCard
        websiteUrl={fields.websiteUrl}
        onWebsiteUrlChange={(value) => update('websiteUrl', value)}
        websiteSuggested={suggested.has('websiteUrl')}
        instagramUsername={instagramUsername}
        website={website}
        hasLogo={kit.logoUrl !== null}
        onResult={(draft, suggestions) => {
          applyDraft(draft)
          setWebsite(suggestions)
        }}
      />

      <Section title={t('brandForm.text2')}>
        <div className="grid gap-4 sm:grid-cols-3">
          {text('name', { placeholder: t('brandForm.text3') })}
          {text('category', { placeholder: t('brandForm.text4') })}
          <AccountKindField value={fields.accountKind} onChange={(value) => update('accountKind', value)} />
        </div>
        {text('description', { rows: 3, placeholder: t('brandForm.text5') })}
      </Section>

      {/* The Brand tour's "voice and facts" step points here. */}
      <div data-tour="brand-suara">
        <Section title={t('brandForm.text6')}>
          {text('audience', { placeholder: t('brandForm.text7') })}
          {text('voice', {
            rows: 3,
            placeholder: t('brandForm.text8'),
          })}
          <ContentLanguageField chosen={kit.contentLanguage} />
          <div className="grid gap-4 sm:grid-cols-2">
            {text('wordsUse', { rows: 2, placeholder: t('brandForm.text9') })}
            {text('wordsAvoid', { rows: 2, placeholder: t('brandForm.text10') })}
          </div>
          {text('facts', {
            rows: 5,
            placeholder: t('brandForm.factsPlaceholder'),
            hint: t('brandForm.text11'),
          })}
        </Section>
      </div>

      </div>

      <div hidden={tab !== 'visual'} className="space-y-6">
      <Section title={t('brandForm.text12')}>
        {/* The Brand tour points at each part of this tab: style, logo and colours, design rules. */}
        <div data-tour="brand-gaya" className="space-y-2">
          <p className="text-sm font-medium text-zinc-900">{t('fields.designStyle')}</p>
          <p className="text-xs text-zinc-500">
            {t('brandForm.text13')}</p>
          <PackShowcase designStyle={isDesignStyle(fields.designStyle) ? fields.designStyle : ''} templatePack={fields.templatePack}
            onChange={(choice) => { update('designStyle', choice.designStyle); update('templatePack', choice.templatePack) }} />
        </div>
        <div data-tour="brand-logo" className="space-y-4">
          <LogoField logoUrl={kit.logoUrl} placement={kit.logoPlacement} brandName={fields.name} background={primaryPalette(fields.colors)?.accent ?? null} />
          <PaletteField
            colors={fields.colors}
            onChange={(colors) => update('colors', colors)}
            websiteColors={website?.colors ?? []}
          />
        </div>
        <FontFields fields={fields} suggested={suggested} fonts={website?.fonts ?? []} onChange={update} />
        <VisualStyleField
          value={fields.visualStyle}
          suggested={suggested.has('visualStyle')}
          onChange={(value) => update('visualStyle', value)}
          onAnalyzed={(visualStyle, colors) => {
            applyDraft({ visualStyle })
            if (fields.colors.length === 0 && colors.length > 0) {
              update('colors', colors.slice(0, MAX_COLORS).map((hex, index) => ({ hex, role: ROLE_ORDER[index] ?? 'aksen' })))
            }
          }}
          referenceCount={Math.min(references.length, visualLimit)}
        />
        <div data-tour="brand-batasan">
          {text('designRules', { rows: 3, placeholder: t('brandForm.designRulesPlaceholder'), hint: t('brandForm.designRulesHint') })}
        </div>
      </Section>
      </div>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-white/95 p-3 shadow-sm backdrop-blur">
        <button data-tour="brand-simpan" type="submit" disabled={pending || !dirty} className={PRIMARY_BUTTON}>
          {pending ? t('brandForm.text14') : t('brandForm.text15')}
        </button>
        {dirty && !result && (
          <span className="text-sm text-amber-700">
            {t('brandForm.unsaved', { suggested: suggested.size > 0 ? 'yes' : 'no' })}
          </span>
        )}
        {result && (
          <span role={result.ok ? 'status' : 'alert'} className={`text-sm ${result.ok ? 'text-emerald-700' : 'text-red-700'}`}>
            {result.message}
          </span>
        )}
      </div>
    </form>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={CARD}>
      <h2 className="font-medium text-zinc-900">{title}</h2>
      {children}
    </section>
  )
}

interface TextFieldProps {
  field: BrandTextField
  value: string
  suggested: boolean
  onChange: (value: string) => void
  rows?: number
  placeholder?: string
  hint?: string
}

function TextField({ field, value, suggested, onChange, rows, placeholder, hint }: TextFieldProps) {
  const t = useTranslations('brand')
  const className = `${FIELD} ${suggested ? SUGGESTED : ''}`
  const limit = BRAND_TEXT_LIMITS[field]
  return (
    <label className={LABEL}>
      <span>
        {t(`fields.${field}`)}
        {suggested && <span className="ml-2 text-xs font-normal text-amber-700">{t('brandForm.text18')}</span>}
      </span>
      {rows ? (
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          rows={rows}
          maxLength={limit}
          placeholder={placeholder}
          className={className}
        />
      ) : (
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={limit}
          placeholder={placeholder}
          className={className}
        />
      )}
      {hint && <span className="block text-xs font-normal text-zinc-500">{hint}</span>}
    </label>
  )
}

interface AnalysisCardProps {
  websiteUrl: string
  onWebsiteUrlChange: (value: string) => void
  websiteSuggested: boolean
  instagramUsername: string | null
  website: WebsiteSuggestions | null
  hasLogo: boolean
  onResult: (draft: Partial<Record<BrandTextField, string>>, website: WebsiteSuggestions | null) => void
}

function AnalysisCard(props: AnalysisCardProps) {
  const t = useTranslations('brand')
  const { websiteUrl, onWebsiteUrlChange, websiteSuggested, instagramUsername, website, hasLogo, onResult } = props
  const [includeInstagram, setIncludeInstagram] = useState(instagramUsername !== null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])

  async function analyze() {
    setPending(true)
    setError(null)
    setWarnings([])
    const response: ProfileResult = await analyzeProfileAction(websiteUrl, includeInstagram && instagramUsername !== null).catch(
      () => ({ error: t('shared.failed') }),
    )
    setPending(false)
    if ('error' in response) {
      setError(response.error)
      return
    }
    setWarnings(response.warnings)
    // The page that answered, after redirects, is the address worth keeping.
    onResult(response.website ? { ...response.draft, websiteUrl: response.website.url } : response.draft, response.website)
  }

  return (
    <section data-tour="brand-isi-otomatis" className={`${CARD} border-zinc-300 bg-zinc-50`}>
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 font-medium text-zinc-900">
          <Sparkles size={16} aria-hidden="true" />
          {t('brandForm.text19')}</h2>
        <p className="text-sm text-zinc-500">
          {t('brandForm.text20')}</p>
      </div>
      <label className={LABEL}>
        <span>{t('fields.websiteUrl')}</span>
        <input
          value={websiteUrl}
          onChange={(event) => onWebsiteUrlChange(event.target.value)}
          maxLength={BRAND_TEXT_LIMITS.websiteUrl}
          placeholder={t('brandForm.text21')}
          inputMode="url"
          className={`${FIELD} ${websiteSuggested ? SUGGESTED : ''}`}
        />
      </label>
      {instagramUsername ? (
        <label className="flex items-center gap-2 text-sm text-zinc-800">
          <input type="checkbox" checked={includeInstagram} onChange={(event) => setIncludeInstagram(event.target.checked)} />
          {t('brandForm.includeAccount', { username: instagramUsername })}
        </label>
      ) : (
        <p className="text-sm text-zinc-500">{t('brandForm.text23')}</p>
      )}
      <button type="button" onClick={analyze} disabled={pending} className={PRIMARY_BUTTON}>
        <Sparkles size={16} aria-hidden="true" />
        {pending ? t('brandForm.text24') : t('brandForm.text25')}
      </button>
      {error && <Notice tone="error">{error}</Notice>}
      {warnings.map((warning) => (
        <Notice key={warning} tone="warning">
          {warning}
        </Notice>
      ))}
      {website && <WebsiteImages website={website} hasLogo={hasLogo} />}
    </section>
  )
}

function WebsiteImages({ website, hasLogo }: { website: WebsiteSuggestions; hasLogo: boolean }) {
  const t = useTranslations('brand')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const storageFull = useStorageFull()

  async function run(url: string, action: () => Promise<string | null>, success: string) {
    setBusy(url)
    const failure = await action().catch(() => t('shared.failed'))
    setBusy(null)
    setMessage(storageFull(failure) ? null : failure ? { ok: false, text: failure } : { ok: true, text: success })
  }

  const useAsLogo = (url: string) => run(url, () => logoFromUrlAction(url), t('brandForm.text26'))
  if ((hasLogo || website.logoUrls.length === 0) && website.imageUrls.length === 0) return null
  return (
    <div className="space-y-3">
      {!hasLogo && (
        <ImageChoices title={t('brandForm.text27')} urls={website.logoUrls} busy={busy} label={t('brandForm.text28')} onPick={useAsLogo} />
      )}
      {website.imageUrls.length > 0 && (
        <p className="text-xs text-zinc-500">{t('brandForm.text29')}</p>
      )}
      {message && <Notice tone={message.ok ? 'success' : 'error'}>{message.text}</Notice>}
    </div>
  )
}

interface ImageChoicesProps {
  title: string
  urls: string[]
  busy: string | null
  label: string
  onPick: (url: string) => void
}

function ImageChoices({ title, urls, busy, label, onPick }: ImageChoicesProps) {
  const t = useTranslations('brand')
  if (urls.length === 0) return null
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">{title}</p>
      <ul className="flex flex-wrap gap-3">
        {urls.map((url) => (
          <li key={url} className="w-36 space-y-1.5">
            <div className="flex h-24 items-center justify-center overflow-hidden rounded-lg border border-zinc-200 bg-white p-2">
              <ExternalImage src={url} className="max-h-full max-w-full object-contain" />
            </div>
            <button type="button" onClick={() => onPick(url)} disabled={busy !== null} className={`${BUTTON} w-full justify-center text-xs`}>
              {busy === url ? t('brandForm.text30') : label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Brand › Bahasa konten: the language of everything written for the brand's audience (ideas, scripts, slide text,
 * captions, Threads), apart from the language the owner reads the app in. Saved at once, like the logo's placement.
 */
function ContentLanguageField({ chosen }: { chosen: ContentLanguage | null }) {
  const t = useTranslations('brand')
  // A brand that has not chosen follows the language of the app.
  const display: ContentLanguage = useLocale() === 'en' ? 'en' : 'id'
  const [picked, setPicked] = useState(chosen)
  const [error, setError] = useState<string | null>(null)
  const active = picked ?? display

  async function pick(language: ContentLanguage) {
    setPicked(language)
    setError(null)
    const failure = await saveContentLanguageAction(language).catch(() => t('shared.failed'))
    if (failure) {
      setPicked(chosen)
      setError(failure)
    }
  }

  return (
    <div className="space-y-2">
      <div>
        <p className="text-sm font-medium text-zinc-900">{t('contentLanguage.title')}</p>
        <p className="text-xs text-zinc-500">{t('contentLanguage.hint')}</p>
      </div>
      <div role="group" aria-label={t('contentLanguage.title')} className="grid gap-2 sm:grid-cols-3">
        {CONTENT_LANGUAGES.map((language) => (
          <button
            key={language}
            type="button"
            aria-pressed={active === language}
            onClick={() => void pick(language)}
            className={`rounded-lg border bg-white px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${active === language ? 'border-zinc-900 ring-1 ring-zinc-900' : 'border-zinc-200 hover:border-zinc-400'}`}
          >
            <span className="block text-sm font-medium text-zinc-900">{t(`contentLanguage.options.${language}.label`)}</span>
            <span className="block text-xs text-zinc-500">{t(`contentLanguage.options.${language}.description`)}</span>
          </button>
        ))}
      </div>
      {picked === null && <p className="text-xs text-zinc-500">{t('contentLanguage.following')}</p>}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  )
}

interface LogoFieldProps {
  logoUrl: string | null
  placement: LogoPlacement
  /** For the preview: the brand's name as a slide's headline, on its first colour. */
  brandName: string
  background: string | null
}

function LogoField({ logoUrl, placement: saved, brandName, background }: LogoFieldProps) {
  const t = useTranslations('brand')
  const inputRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Shown at once; a save that fails puts the saved choice back.
  const [placement, setPlacement] = useState(saved)

  async function place(next: LogoPlacement) {
    setPlacement(next)
    setError(null)
    const failure = await saveLogoPlacementAction(next.position, next.size).catch(() => t('shared.failed'))
    if (failure) {
      setPlacement(saved)
      setError(failure)
    }
  }

  const storageFull = useStorageFull()

  async function run(action: () => Promise<string | null>) {
    setPending(true)
    const failure = await action().catch(() => t('shared.failed'))
    setError(storageFull(failure) ? null : failure)
    setPending(false)
  }

  function upload(file: File) {
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      setError(t('brandForm.text31'))
      return
    }
    const formData = new FormData()
    formData.set('file', file)
    void run(() => uploadLogoAction(formData))
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-zinc-900">{t('brandForm.text32')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex size-20 items-center justify-center overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 p-2">
          {logoUrl ? (
            <MediaImage src={logoUrl} alt={t('brandForm.text33')} className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-zinc-400">{t('brandForm.text34')}</span>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={LOGO_TYPES}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) upload(file)
          }}
        />
        <button type="button" onClick={() => inputRef.current?.click()} disabled={pending} className={BUTTON}>
          <ImagePlus size={16} aria-hidden="true" />
          {pending ? t('brandForm.text30') : logoUrl ? t('brandForm.text35') : t('brandForm.text36')}
        </button>
        {logoUrl && (
          <button
            type="button"
            onClick={async () => {
              if (await confirmDialog({
                title: t('brandForm.text37'),
                description: t('brandForm.text38'),
                confirmLabel: t('brandForm.text39'),
                tone: 'danger',
              })) void run(removeLogoAction)
            }}
            disabled={pending}
            className={`${BUTTON} hover:text-red-600`}
          >
            {t('brandForm.text39')}</button>
        )}
      </div>
      <p className="text-xs text-zinc-500">{t('brandForm.text40')}</p>
      {logoUrl && (
        <div className="flex flex-wrap gap-4 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3">
          <LogoPreview logoUrl={logoUrl} placement={placement} brandName={brandName} background={background} />
          <div className="min-w-0 flex-1 space-y-3">
            <p className="text-xs text-zinc-600">{t('logoPlacement.hint')}</p>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-zinc-900">{t('logoPlacement.size')}</p>
              <div role="group" aria-label={t('logoPlacement.size')} className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5">
                {LOGO_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={placement.size === size}
                    onClick={() => void place({ ...placement, size })}
                    className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${placement.size === size ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:text-zinc-900'}`}
                  >
                    {t(`logoPlacement.sizes.${size}`)}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-zinc-900">{t('logoPlacement.position')}</p>
              <div role="group" aria-label={t('logoPlacement.position')} className="grid w-fit grid-cols-3 gap-1.5">
                {LOGO_POSITIONS.map((position) => {
                  const [vertical, horizontal] = position.split('-')
                  const active = placement.position === position
                  return (
                    <button
                      key={position}
                      type="button"
                      aria-pressed={active}
                      aria-label={t(`logoPlacement.positions.${position}`)}
                      title={t(`logoPlacement.positions.${position}`)}
                      onClick={() => void place({ ...placement, position })}
                      className={`relative size-11 rounded-lg border bg-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${active ? 'border-zinc-900 ring-1 ring-zinc-900' : 'border-zinc-200 hover:border-zinc-400'}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute size-2.5 rounded-sm ${active ? 'bg-zinc-900' : 'bg-zinc-300'} ${vertical === 'top' ? 'top-1.5' : 'bottom-1.5'} ${horizontal === 'left' ? 'left-1.5' : horizontal === 'right' ? 'right-1.5' : 'left-1/2 -translate-x-1/2'}`}
                      />
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  )
}

const PREVIEW = { width: 132, height: 165 }

/** Whether white text reads on this colour. */
function isDark(hex: string): boolean {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex)?.[1]
  if (!value) return true
  const [red, green, blue] = [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16))
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255 < 0.6
}

/** A small 4:5 slide with the logo where the stamp will put it: the same geometry as the server (logoBox). */
function LogoPreview({ logoUrl, placement, brandName, background }: Omit<LogoFieldProps, 'logoUrl'> & { logoUrl: string }) {
  const t = useTranslations('brand')
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null)
  const color = background ?? '#14151f'
  const box = natural ? logoBox(PREVIEW, natural, placement) : null
  /** Also from the ref: a picture that finished loading before hydration never fires onLoad. */
  function measure(image: HTMLImageElement | null) {
    if (!image?.complete || image.naturalWidth === 0) return
    const { naturalWidth: width, naturalHeight: height } = image
    setNatural((current) => (current?.width === width && current.height === height ? current : { width, height }))
  }
  return (
    <figure className="flex shrink-0 flex-col items-center gap-1.5">
      <div
        role="img"
        aria-label={t('logoPlacement.previewLabel', { position: t(`logoPlacement.positions.${placement.position}`) })}
        className={`relative overflow-hidden rounded-xl ${isDark(color) ? 'text-white' : 'text-zinc-900'}`}
        style={{ ...PREVIEW, backgroundColor: color }}
      >
        <span className={`absolute inset-x-3 line-clamp-3 text-[15px] leading-tight font-bold ${placement.position.startsWith('top') ? 'top-9' : 'top-3.5'}`}>
          {brandName || t('logoPlacement.sample')}
        </span>
        {/* A signed link to our own storage; its natural size sets the box. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl}
          alt=""
          ref={measure}
          onLoad={(event) => measure(event.currentTarget)}
          className="absolute object-contain"
          style={box ? { left: box.left, top: box.top, width: box.width, height: box.height } : { visibility: 'hidden', width: 1, height: 1 }}
        />
      </div>
      <figcaption className="text-xs text-zinc-500">{t('logoPlacement.preview')}</figcaption>
    </figure>
  )
}

const ROLE_ORDER = Object.keys(COLOR_ROLES) as ColorRole[]

/** The first role the palette doesn't have yet, so swatches land as Utama, Sekunder, … in turn. */
const nextRole = (colors: BrandColor[]): ColorRole =>
  ROLE_ORDER.find((role) => !colors.some((color) => color.role === role)) ?? 'aksen'

interface PaletteFieldProps {
  colors: BrandColor[]
  onChange: (colors: BrandColor[]) => void
  websiteColors: string[]
}

function PaletteField({ colors, onChange, websiteColors }: PaletteFieldProps) {
  const t = useTranslations('brand')
  const full = colors.length >= MAX_COLORS
  const used = new Set(colors.map((color) => color.hex))
  const add = (hex: string) => !full && onChange([...colors, { hex, role: nextRole(colors) }])
  const change = (index: number, patch: Partial<BrandColor>) =>
    onChange(colors.map((color, position) => (position === index ? { ...color, ...patch } : color)))

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-zinc-900">
        {t('brandForm.text41')}<span className="font-normal text-zinc-500">({colors.length}/{MAX_COLORS})</span>
      </p>
      {colors.length > 0 && (
        <ul className="space-y-2">
          {colors.map((color, index) => (
            <li key={index} className="flex flex-wrap items-center gap-2">
              <input
                type="color"
                value={color.hex}
                onChange={(event) => change(index, { hex: event.target.value })}
                aria-label={t('brandForm.text42', { v0: index + 1 })}
                className="h-9 w-12 cursor-pointer rounded border border-zinc-200 bg-white"
              />
              <code className="w-20 text-sm text-zinc-700">{color.hex}</code>
              <select
                value={color.role}
                onChange={(event) => change(index, { role: event.target.value as ColorRole })}
                aria-label={t('brandForm.text43', { v0: index + 1 })}
                className={FIELD.replace('w-full', 'w-auto')}
              >
                {ROLE_ORDER.map((role) => (
                  <option key={role} value={role}>
                    {t(`colorRoles.${role}`)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onChange(colors.filter((_, position) => position !== index))}
                aria-label={t('brandForm.text44', { v0: color.hex })}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-red-600"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={() => add('#000000')} disabled={full} className={BUTTON}>
        <Plus size={16} aria-hidden="true" />
        {t('brandForm.text45')}</button>
      <Swatches title={t('brandForm.text46')} colors={websiteColors} used={used} disabled={full} onPick={add} />
    </div>
  )
}

interface SwatchesProps {
  title: string
  colors: string[]
  used: Set<string>
  disabled: boolean
  onPick: (hex: string) => void
}

function Swatches({ title, colors, used, disabled, onPick }: SwatchesProps) {
  const t = useTranslations('brand')
  const available = colors.filter((hex) => !used.has(hex))
  if (available.length === 0) return null
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-zinc-500">{title} {t('brandForm.text48')}</p>
      <div className="flex flex-wrap gap-1.5">
        {available.map((hex) => (
          <button
            key={hex}
            type="button"
            onClick={() => onPick(hex)}
            disabled={disabled}
            title={hex}
            aria-label={t('brandForm.text49', { v0: hex })}
            className="size-8 rounded-md border border-zinc-200 shadow-sm disabled:opacity-40"
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>
    </div>
  )
}

interface FontFieldsProps {
  fields: BrandFields
  suggested: ReadonlySet<BrandTextField>
  fonts: string[]
  onChange: (field: 'headingFont' | 'bodyFont', value: string) => void
}

function FontFields({ fields, suggested, fonts, onChange }: FontFieldsProps) {
  const t = useTranslations('brand')
  const style = designStyleOf(fields.designStyle)
  const recommended = { headingFont: style?.headingFont ?? DEFAULT_HEADING_FONT, bodyFont: style?.bodyFont ?? DEFAULT_BODY_FONT }
  return (
    <div className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        {(['headingFont', 'bodyFont'] as const).map((field) => (
          <FontSelect
            key={field}
            label={t(`fields.${field}`)}
            value={fields[field]}
            onChange={(value) => onChange(field, value)}
            recommended={recommended[field]}
            extra={fonts}
            className={suggested.has(field) ? SUGGESTED : ''}
          />
        ))}
      </div>
      <FontPreview heading={fields.headingFont || recommended.headingFont} body={fields.bodyFont || recommended.bodyFont} />
      {fonts.length > 0 && <p className="text-xs text-zinc-500">{t('brandForm.websiteFonts', { fonts: fonts.join(', ') })}</p>}
    </div>
  )
}

function AccountKindField({ value, onChange }: { value: string; onChange: (value: AccountKind | '') => void }) {
  const t = useTranslations('brand')
  return (
    <label className={LABEL}>
      <span>{t('fields.accountKind')}</span>
      <select
        value={value}
        onChange={(event) => onChange(isAccountKind(event.target.value) ? event.target.value : '')}
        className={FIELD}
      >
        <option value="">{t('brandForm.text51')}</option>
        {(Object.keys(ACCOUNT_KINDS) as AccountKind[]).map((kind) => (
          <option key={kind} value={kind}>
            {t(`accountKinds.${kind}`)}
          </option>
        ))}
      </select>
    </label>
  )
}

const primaryPalette = (colors: BrandColor[]) => {
  const hex = colors.find((color) => color.role === 'utama')?.hex
  return hex ? { accent: hex } : undefined
}

interface VisualStyleFieldProps {
  value: string
  suggested: boolean
  onChange: (value: string) => void
  onAnalyzed: (visualStyle: string, colors: string[]) => void
  referenceCount: number
}

function VisualStyleField({ value, suggested, onChange, onAnalyzed, referenceCount }: VisualStyleFieldProps) {
  const t = useTranslations('brand')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [summary, setSummary] = useState<string | null>(null)

  async function analyze() {
    setPending(true)
    setError(null)
    setSummary(null)
    const response: VisualResult = await analyzeVisualAction().catch(() => ({ error: t('shared.failed') }))
    setPending(false)
    if ('error' in response) {
      setError(response.error)
      return
    }
    onAnalyzed(response.visualStyle, response.colors)
    const skipped =
      response.skipped > 0
        ? t('brandForm.text52', { v0: response.skipped })
        : ''
    setSummary(
      referenceCount === 0
        ? t('brandForm.text53', { v0: response.used, v1: skipped })
        : t('brandForm.text54', { v0: response.used, v1: skipped }),
    )
  }

  return (
    <div className="space-y-2">
      <TextField
        field="visualStyle"
        value={value}
        suggested={suggested}
        onChange={onChange}
        rows={5}
        placeholder={t('brandForm.text55')}
      />
      <button type="button" onClick={analyze} disabled={pending} className={BUTTON}>
        <Sparkles size={16} aria-hidden="true" />
        {pending
          ? t('brandForm.text56')
          : referenceCount === 0
            ? t('brandForm.text57')
            : t('brandForm.text58', { v0: referenceCount })}
      </button>
      {summary && <p className="text-xs text-zinc-500">{summary}</p>}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  )
}
