import { inlineParts } from '@/lib/guide'

/** A step's text with its **button names** marked the way the guide shows them: bold, on a mint highlight. */
export function GuideText({ text }: { text: string }) {
  return (
    <>
      {inlineParts(text).map((part, index) => part.bold
        ? <strong key={index} className="rounded-[5px] bg-mint/70 px-1 py-px font-semibold text-ink [box-decoration-break:clone]">{part.text}</strong>
        : <span key={index}>{part.text}</span>)}
    </>
  )
}
