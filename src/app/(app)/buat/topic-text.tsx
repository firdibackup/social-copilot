'use client'

import type { ReactNode, Ref } from 'react'
import { pastedImage } from '@/lib/paste'
import type { ImageAttachment } from './image-attachment'

interface TopicTextProps {
  text: string
  onText: (text: string) => void
  /** Ctrl/⌘+Enter. */
  onSend: () => void
  /** Draws the text formatted, e.g. as a script. It lies under the plain textarea, so it may change color and stroke only. */
  format?: (text: string) => ReactNode
  readOnly?: boolean
  placeholder: string
  label: string
  /** Takes a pasted image; off without one. */
  picture?: ImageAttachment
  /** Text size and smallest height. */
  className: string
  field?: Ref<HTMLTextAreaElement>
}

/** A text box that grows with its text: Enter is a new line, Ctrl/⌘+Enter sends. */
export function TopicText({ text, onText, onSend, format, readOnly = false, placeholder, label, picture, className, field }: TopicTextProps) {
  // One box model for the textarea and the copy under it, so both wrap the same.
  const box = `${className} w-full whitespace-pre-wrap break-words leading-relaxed`
  return (
    <div className="relative">
      {/* Sizes the box to its text, also in browsers without field-sizing, and shows the formatted text. */}
      <div aria-hidden="true" className={`${box} pointer-events-none ${format ? 'text-ink' : 'invisible'} ${readOnly ? 'opacity-50' : ''}`}>
        {format ? format(text) : text}
        {'\u200b'}
      </div>
      <textarea
        ref={field}
        value={text}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return
          event.preventDefault()
          onSend()
        }}
        onPaste={(event) => {
          const image = picture && !readOnly ? pastedImage(event) : null
          if (!image) return
          event.preventDefault()
          void picture?.attach(image)
        }}
        readOnly={readOnly}
        placeholder={placeholder}
        aria-label={label}
        className={`${box} absolute inset-0 resize-none overflow-hidden border-0 bg-transparent caret-accent selection:bg-accent/20 placeholder:text-ink-soft focus:outline-none ${format ? 'text-transparent' : 'text-ink'}`}
      />
    </div>
  )
}
