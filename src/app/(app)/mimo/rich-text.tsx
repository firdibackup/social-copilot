import { Fragment } from 'react'
import { boldParts, parseRichText, type RichBlock } from '@/lib/rich-text'

const Inline = ({ text }: { text: string }) =>
  boldParts(text).map((part, index) => (part.bold ? <strong key={index} className="font-semibold">{part.text}</strong> : <Fragment key={index}>{part.text}</Fragment>))

/** Mimo's written answer, also while it is still being written. */
export function RichText({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed break-words text-ink">
      {parseRichText(text).map((block, index) => <Block key={index} block={block} />)}
    </div>
  )
}

function Block({ block }: { block: RichBlock }) {
  switch (block.type) {
    case 'heading':
      return <h3 className="pt-1 font-semibold">{block.text}</h3>
    case 'text':
      return <p className="whitespace-pre-wrap"><Inline text={block.text} /></p>
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul'
      return (
        <List start={block.ordered ? block.start : undefined} className={`space-y-1.5 pl-5 marker:text-ink-muted ${block.ordered ? 'list-decimal' : 'list-disc'}`}>
          {block.items.map((item, index) => <li key={index} className="pl-1 whitespace-pre-wrap"><Inline text={item} /></li>)}
        </List>
      )
    }
    case 'table':
      return (
        <div className="overflow-x-auto rounded-xl border border-hairline bg-paper">
          <table className="w-full min-w-[28rem] text-left">
            <thead className="border-b border-hairline bg-zinc-50 text-xs text-ink-muted">
              <tr>{block.head.map((cell, index) => <th key={index} scope="col" className="px-3 py-2 font-medium"><Inline text={cell} /></th>)}</tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {block.rows.map((row, index) => (
                <tr key={index} className="align-top">
                  {row.map((cell, column) => <td key={column} className={`px-3 py-2 ${column === 0 ? 'font-medium' : ''}`}><Inline text={cell} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}
