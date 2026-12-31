import type { IconBaseProps } from 'react-icons'
import { BsInstagram, BsThreads } from 'react-icons/bs'
import { IoLogoTiktok } from 'react-icons/io5'

/**
 * The platforms' marks, the same everywhere in the app and on the homepage (owner, 31 Dec 2026). They are filled shapes
 * in the text's colour: size them with `size`, a stroke only blots them. Decorative, so always write the name beside it.
 */
export function InstagramIcon(props: IconBaseProps) {
  return <BsInstagram size={18} aria-hidden="true" {...props} />
}

export function ThreadsIcon(props: IconBaseProps) {
  return <BsThreads size={18} aria-hidden="true" {...props} />
}

export function TikTokIcon(props: IconBaseProps) {
  return <IoLogoTiktok size={18} aria-hidden="true" {...props} />
}
