export type RichBlock =
  | { type: 'heading'; text: string }
  | { type: 'list'; ordered: boolean; start: number; items: string[] }
  | { type: 'table'; head: string[]; rows: string[][] }
  | { type: 'text'; text: string }

const HEADING = /^#{1,6}\s+(.+?)\s*#*$/
const ITEM = /^(?:[-*•]|(\d{1,3})[.)])\s+(.+)$/
const DIVIDER = /^\|?(?:\s*:?-{2,}:?\s*\|)+(?:\s*:?-{2,}:?\s*)?$/

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim())

/**
 * Mimo's answer as blocks: headings, lists, tables, and text with its own line breaks. Only what the system prompt
 * allows is read; anything else stays text as written. Pure, and safe on an answer that is still being written.
 */
export function parseRichText(source: string): RichBlock[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const blocks: RichBlock[] = []
  let open: RichBlock | null = null
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trimEnd()
    const trimmed = line.trim()
    if (!trimmed) {
      open = null
      continue
    }
    const heading = HEADING.exec(trimmed)
    if (heading) {
      blocks.push({ type: 'heading', text: heading[1].replace(/\*\*/g, '') })
      open = null
      continue
    }
    if (trimmed.startsWith('|') && DIVIDER.test(lines[index + 1]?.trim() ?? '')) {
      const head = cells(trimmed)
      const rows: string[][] = []
      for (index += 2; lines[index]?.trim().startsWith('|'); index++) {
        const row = cells(lines[index])
        rows.push(head.map((_, column) => row[column] ?? ''))
      }
      index--
      blocks.push({ type: 'table', head, rows })
      open = null
      continue
    }
    const item = ITEM.exec(trimmed)
    if (open?.type === 'list' && /^\s/.test(line)) {
      // Indented under an item: its second line, or a point of its own.
      open.items[open.items.length - 1] += `\n${item && !item[1] ? `• ${item[2]}` : trimmed}`
      continue
    }
    if (item) {
      const ordered = item[1] !== undefined
      if (open?.type !== 'list' || open.ordered !== ordered) {
        open = { type: 'list', ordered, start: ordered ? Number(item[1]) : 1, items: [] }
        blocks.push(open)
      }
      open.items.push(item[2])
      continue
    }
    if (open?.type === 'list') open.items[open.items.length - 1] += `\n${trimmed}`
    else if (open?.type === 'text') open.text += `\n${trimmed}`
    else {
      open = { type: 'text', text: trimmed }
      blocks.push(open)
    }
  }
  return blocks
}

/** A line's plain and **bold** pieces, in order; an unclosed ** stays as written. Pure. */
export const boldParts = (text: string): { text: string; bold: boolean }[] =>
  text.split(/\*\*([\s\S]+?)\*\*/).map((piece, index) => ({ text: piece, bold: index % 2 === 1 })).filter((piece) => piece.text)
