'use client'

import { Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'
import type { VideoDoc } from '@/lib/video/doc'
import { drawFrame } from '@/lib/video/engine/draw'
import { inLanguage, TEXT_PRESETS, textFromPreset, type TextPreset } from '@/lib/video/presets'
import { STICKER_GROUPS, type Sticker } from '@/lib/video/stickers'
import { TEXT_GROUPS } from '@/lib/video/text-looks'
import { addSticker, addText } from './add-text'
import { cx, PRIMARY, Sided } from './controls'
import { useEditor } from './editor-context'
import { stickerTile, TEXT_LOOP_MS, textTile } from './tile-docs'
import { TileButton, useDocFonts, useTileBackdrop } from './tiles'

const SIZE = [264, 168] as const
const STICKER_SIZE = [144, 144] as const
const REST_MS = 1100

const LOOKS = [{ id: 'own', presets: TEXT_PRESETS }, ...TEXT_GROUPS] as const
type Part = (typeof LOOKS)[number]['id'] | 'stickers'

/** Panel Teks (SPEK-UI 8.3): a new text, a ready-made look for the selected one, or a sticker. */
export function TextPanel() {
  const editor = useEditor()
  const { doc, edit, selectedId, locale } = editor
  const t = useTranslations('video.kanvas')
  const [part, setPart] = useState<Part>('own')
  const chosen = doc.texts.find((item) => item.id === selectedId && !item.icon)
  const pick = (preset: TextPreset) => {
    if (!chosen) return addText(editor, preset)
    const { style, enter, exit, enterMs } = textFromPreset(preset)
    edit((now) => ({ ...now, texts: now.texts.map((item) => item.id === chosen.id ? { ...item, style, enter, exit, enterMs, exitMs: undefined } : item) }))
  }
  const looks = LOOKS.find(({ id }) => id === part)
  return (
    <>
      <div className="px-4 pt-1 pb-3">
        <button type="button" className={cx(PRIMARY, 'w-full')} title={`${t('newText')} (T)`} onClick={() => addText(editor, TEXT_PRESETS[0])}><Plus size={16} aria-hidden="true" />{t('newText')}</button>
      </div>
      <Sided label={t('textGroups.label')} value={part} options={[...LOOKS.map(({ id }) => id), 'stickers' as const].map((id) => [id, t(`textGroups.${id}`)] as const)} onChange={setPart}>
        {looks
          ? (
            <>
              <h3 className="text-[13px] font-semibold text-ink">{t(chosen ? 'restyle' : 'addWith')}</h3>
              <Looks key={part} presets={looks.presets} onPick={pick} />
            </>
          )
          : <Stickers onPick={(sticker) => addSticker(editor, sticker)} />}
      </Sided>
    </>
  )
}

function useTiles(docs: readonly VideoDoc[]) {
  const { sources, clips } = useTileBackdrop(useDocFonts(docs), TEXT_LOOP_MS)
  return (index: number) => (ctx: CanvasRenderingContext2D, ms: number) => drawFrame(ctx, { ...docs[index], clips }, ms, sources)
}

function Looks({ presets, onPick }: { presets: readonly TextPreset[]; onPick: (preset: TextPreset) => void }) {
  const { locale } = useEditor()
  const draw = useTiles(useMemo(() => presets.map((preset) => textTile(preset, locale)), [presets, locale]))
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2">
      {presets.map((preset, index) => (
        <TileButton key={preset.id} size={SIZE} rest={REST_MS} loop={TEXT_LOOP_MS} label={inLanguage(preset.name, locale)} title={inLanguage(preset.hint, locale)} draw={draw(index)} onClick={() => onPick(preset)} />
      ))}
    </div>
  )
}

const STICKERS: readonly Sticker[] = STICKER_GROUPS.flatMap(({ stickers }) => [...stickers])

function Stickers({ onPick }: { onPick: (sticker: Sticker) => void }) {
  const { locale } = useEditor()
  const t = useTranslations('video.kanvas.stickerGroups')
  const draw = useTiles(useMemo(() => STICKERS.map((sticker) => stickerTile(sticker, locale)), [locale]))
  return STICKER_GROUPS.map(({ id, stickers }) => (
    <section key={id} className="space-y-2">
      <h3 className="text-[13px] font-semibold text-ink">{t(id)}</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))] gap-2">
        {stickers.map((sticker) => (
          <TileButton key={sticker.name.id} size={STICKER_SIZE} rest={REST_MS} loop={TEXT_LOOP_MS} label={inLanguage(sticker.name, locale)} draw={draw(STICKERS.indexOf(sticker))} onClick={() => onPick(sticker)} />
        ))}
      </div>
    </section>
  ))
}
