'use client'

import { useTranslations } from 'next-intl'
import { Check } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { fontFamilyOf } from '@/components/font-previews'
import type { BrandColor, ColorRole } from '@/lib/brand-options'
import { PaletteDialog, usePaletteName } from '@/components/palette-dialog'
import { FONT_PAIRS, paletteShortlist, presetColors, presetOf } from '@/lib/brand-presets'
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT, designStyleOf } from '@/lib/design-styles'
import type { OnboardingAnswers } from '@/lib/onboarding-options'
import { contrastRatio } from '@/lib/template-brand'
import { brandColorsAction } from './actions'

/** How often the step asks for the colours while the Instagram fill is still reading the posts, and for how long. */
const READ_POLL_MS = 3_000
const READ_WAIT_MS = 60_000

type LookAnswers = Pick<OnboardingAnswers, 'colors' | 'headingFont' | 'bodyFont'>

/**
 * The optional colours and fonts step. Nothing picked keeps what the system chose: the colours read from Instagram
 * (logo and newest posts) and the fonts of the design style. A preset palette or a font pair replaces them in the kit.
 */
export function LookStep({ answers, onChange }: { answers: OnboardingAnswers; onChange: (patch: Partial<LookAnswers>) => void }) {
  const t = useTranslations('onboarding.flow.look')
  const paletteName = usePaletteName()
  const auto = useInstagramColors()
  const style = designStyleOf(answers.designStyle)
  const styleFonts = { heading: style?.headingFont ?? DEFAULT_HEADING_FONT, body: style?.bodyFont ?? DEFAULT_BODY_FONT }
  const picked = presetOf(answers.colors)
  const autoColors = answers.colors.length === 0
  const autoFonts = !answers.headingFont && !answers.bodyFont

  const shown = autoColors ? auto.colors : answers.colors
  const heading = answers.headingFont || styleFonts.heading
  const body = answers.bodyFont || styleFonts.body

  return (
    <div className="space-y-8">
      <SlidePreview colors={shown} heading={heading} body={body} />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-ink">{t('colors')}</h2>
        <div role="radiogroup" aria-label={t('colors')} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Option selected={autoColors} onSelect={() => onChange({ colors: [] })} wide>
            {auto.colors.length > 0 ? <Swatches colors={auto.colors} /> : <p className="text-xs text-ink-muted">{auto.reading ? t('autoReading') : t('autoEmpty')}</p>}
            <span className="text-sm font-medium text-ink">{t('auto')}</span>
          </Option>
          {paletteShortlist(picked?.id, 6).map((preset) => (
            <Option key={preset.id} selected={picked?.id === preset.id} onSelect={() => onChange({ colors: presetColors(preset) })}>
              <Swatches colors={presetColors(preset)} />
              <span className="text-sm font-medium text-ink">{paletteName(preset)}</span>
            </Option>
          ))}
        </div>
        <PaletteDialog picked={picked?.id ?? null} onPick={(preset) => onChange({ colors: presetColors(preset) })} />
        <p className="text-xs text-ink-soft">{t('presetsNote')}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-ink">{t('fonts')}</h2>
        <div role="radiogroup" aria-label={t('fonts')} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Option selected={autoFonts} onSelect={() => onChange({ headingFont: '', bodyFont: '' })}>
            <FontSample heading={styleFonts.heading} body={styleFonts.body} name={t('fontAuto')} />
          </Option>
          {FONT_PAIRS.map((pair) => (
            <Option
              key={pair.id}
              selected={answers.headingFont === pair.heading && answers.bodyFont === pair.body}
              onSelect={() => onChange({ headingFont: pair.heading, bodyFont: pair.body })}
            >
              <FontSample heading={pair.heading} body={pair.body} name={t(`fontPairs.${pair.id}`)} />
            </Option>
          ))}
        </div>
        <p className="text-xs text-ink-soft">{t('fontNote')}</p>
      </section>
    </div>
  )
}

/** The kit's colours from the Instagram login's fill, asked again while that fill is still reading the posts. */
function useInstagramColors(): { colors: BrandColor[]; reading: boolean } {
  const [state, setState] = useState<{ colors: BrandColor[]; reading: boolean }>({ colors: [], reading: true })
  useEffect(() => {
    let live = true
    void (async () => {
      const until = Date.now() + READ_WAIT_MS
      while (live) {
        const result = await brandColorsAction().catch(() => ({ colors: [], reading: false }))
        if (!live) return
        const reading = result.reading && Date.now() < until
        setState({ colors: result.colors, reading })
        if (!reading) return
        await new Promise((resolve) => window.setTimeout(resolve, READ_POLL_MS))
      }
    })()
    return () => {
      live = false
    }
  }, [])
  return state
}

const colorOf = (colors: readonly BrandColor[], role: ColorRole) => colors.find((color) => color.role === role)?.hex

/** A small cover in the chosen colours and fonts, so the owner sees what the choice does. */
function SlidePreview({ colors, heading, body }: { colors: BrandColor[]; heading: string; body: string }) {
  const t = useTranslations('onboarding.flow.look')
  const background = colorOf(colors, 'latar') ?? '#ffffff'
  const main = colorOf(colors, 'utama') ?? '#111111'
  const ink = colorOf(colors, 'teks') ?? (contrastRatio('#111111', background) >= contrastRatio('#ffffff', background) ? '#111111' : '#ffffff')
  const accent = colorOf(colors, 'aksen') ?? colorOf(colors, 'sekunder') ?? main
  const onMain = contrastRatio('#ffffff', main) >= contrastRatio('#111111', main) ? '#ffffff' : '#111111'
  return (
    <figure className="space-y-2">
      <figcaption className="text-sm font-semibold text-ink">{t('preview')}</figcaption>
      <div className="relative overflow-hidden rounded-2xl border border-hairline p-6 transition-colors sm:p-8" style={{ background }}>
        <span className="absolute -right-8 -bottom-10 size-28 rounded-full opacity-80" style={{ background: accent }} aria-hidden="true" />
        <p className="relative text-2xl leading-tight font-bold sm:text-3xl" style={{ color: ink, fontFamily: fontFamilyOf(heading) }}>{t('previewTitle')}</p>
        <p className="relative mt-2 max-w-sm text-sm leading-relaxed opacity-80" style={{ color: ink, fontFamily: fontFamilyOf(body) }}>{t('previewBody')}</p>
        <span className="relative mt-5 inline-flex rounded-full px-4 py-2 text-sm font-semibold" style={{ background: main, color: onMain, fontFamily: fontFamilyOf(body) }}>
          {t('previewButton')}
        </span>
      </div>
    </figure>
  )
}

function Swatches({ colors }: { colors: readonly BrandColor[] }) {
  return (
    <span className="flex h-8 w-full overflow-hidden rounded-lg border border-black/5" aria-hidden="true">
      {colors.map((color) => <span key={`${color.role}${color.hex}`} className="flex-1" style={{ background: color.hex }} />)}
    </span>
  )
}

function FontSample({ heading, body, name }: { heading: string; body: string; name: string }) {
  return (
    <>
      <span className="text-2xl leading-none font-bold text-ink" style={{ fontFamily: fontFamilyOf(heading) }} aria-hidden="true">Aa</span>
      <span className="text-sm font-medium text-ink">{name}</span>
      <span className="pr-5 text-xs text-ink-muted" style={{ fontFamily: fontFamilyOf(body) }}>{heading} · {body}</span>
    </>
  )
}

function Option({ selected, onSelect, wide = false, children }: { selected: boolean; onSelect: () => void; wide?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`relative flex min-h-20 flex-col items-start justify-start gap-2 rounded-xl border bg-white p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        wide ? 'col-span-2 sm:col-span-4' : ''
      } ${selected ? 'border-accent ring-1 ring-accent' : 'border-hairline hover:border-zinc-300'}`}
    >
      {children}
      {selected && <Check size={16} className="absolute right-3 bottom-3 text-accent" aria-hidden="true" />}
    </button>
  )
}
