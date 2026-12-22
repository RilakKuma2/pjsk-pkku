// Local packaging only. No network, hosting credentials, or remote uploads.
import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { galleryFiles } from './gallery.ts'

const web = fileURLToPath(new URL('../../web/', import.meta.url))
const input = fileURLToPath(new URL('../output/', import.meta.url))
const out = join(web, 'output')
if (
  !existsSync(join(web, 'index.html')) ||
  lstatSync(web).isSymbolicLink() ||
  (existsSync(out) && lstatSync(out).isSymbolicLink())
)
  throw Error('배포본의 web 폴더를 확인하세요.')
const files = await galleryFiles(input)
const index = 'output/index.json'
const count = JSON.parse(files.get(index).toString()).works.length
const clear = process.argv.includes('--clear')
if (!count && (process.exitCode || !clear))
  throw Error(
    '등록 가능한 작품이 없어 기존 목록을 유지합니다. 빈 목록으로 교체하려면 npm run gallery -- --clear 를 사용하세요.',
  )
mkdirSync(out, { recursive: true })
const generated = /^[a-f0-9]{16}-[a-f0-9]{16}\.(json|gif|png)$/
const previous = readdirSync(out, { withFileTypes: true }).filter((e) => e.isFile() && generated.test(e.name))
for (const [name, bytes] of files) {
  const path = join(web, name)
  const tmp = path + '.' + process.pid + '.tmp'
  writeFileSync(tmp, bytes, { flag: 'wx' })
  renameSync(tmp, path)
}
for (const item of previous) if (!files.has('output/' + item.name)) unlinkSync(join(out, item.name))
console.log('web/output 갱신 완료 · ' + count + '개')
