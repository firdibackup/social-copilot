import { Music2, type LucideProps } from 'lucide-react'

/** TikTok, drawn with a plain music note like the rest of the app's outline icons; no brand artwork. */
export function TikTokIcon(props: LucideProps) {
  return <Music2 size={20} strokeWidth={1.75} aria-hidden="true" {...props} />
}
