// Copies the help center's content from the team's shared folder into the repo:
//   node scripts/panduan-sync.mjs <folder>   (e.g. ~/OpenBot/Shared/carousely/panduan)
// konten/{id,en,tour,tur-artikel,tur-halaman,koleksi}.json → src/content/panduan/, and every gambar/<slug>/<n>[-en].png → a webp under
// public/panduan/ plus images.json (its size), so an article only shows the screenshots that exist.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import sharp from 'sharp'

const source = process.argv[2]
if (!source) throw new Error('usage: node scripts/panduan-sync.mjs <folder with konten/ and gambar/>')
const content = 'src/content/panduan'
const images = 'public/panduan'
mkdirSync(content, { recursive: true })

for (const name of ['id', 'en', 'tour', 'tur-artikel', 'tur-halaman', 'koleksi']) {
  const json = JSON.parse(readFileSync(join(source, 'konten', `${name}.json`), 'utf8'))
  writeFileSync(join(content, `${name}.json`), `${JSON.stringify(json, null, 2)}\n`)
}

/** Wide enough for the 760 px column on a 2× screen; bigger only costs bytes. */
const MAX_WIDTH = 1600
const files = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? files(path) : [path]
})
rmSync(images, { recursive: true, force: true })
const manifest = {}
const gallery = join(source, 'gambar')
for (const file of files(gallery).filter((path) => path.endsWith('.png')).sort()) {
  const key = relative(gallery, file).split('\\').join('/')
  const out = join(images, key.replace(/\.png$/, '.webp'))
  mkdirSync(join(out, '..'), { recursive: true })
  const info = await sharp(file).resize({ width: MAX_WIDTH, withoutEnlargement: true }).webp({ quality: 86 }).toFile(out)
  manifest[key] = { width: info.width, height: info.height }
}
writeFileSync(join(content, 'images.json'), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`panduan: ${Object.keys(manifest).length} gambar`)
