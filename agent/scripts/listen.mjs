// Serve only the compiled gallery. Neither the editor nor MCP is mounted here.
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { lstatSync, readFileSync } from 'node:fs'
import { join, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const portArg = args.indexOf('--port')
export const port = Number(portArg < 0 ? process.env.PKKU_PORT || 5198 : args[portArg + 1])
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('포트는 1~65535 사이의 정수여야 합니다.')
const local = '127.0.0.1'
const hosts = [
  ...new Set([
    local,
    ...Object.values(networkInterfaces()).flatMap((addresses) =>
      (addresses ?? [])
        .filter(
          ({ family, address, internal }) =>
            !internal && family === 'IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address),
        )
        .map(({ address }) => address),
    ),
  ]),
]
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
}
const page =
  /^(?:index\.html|guide\.html|DEPENDENCIES\.md|THIRD_PARTY_NOTICES\.txt|assets\/[\w-]+-[\w-]{8}\.(?:js|css|html|png|gif|json)|output\/(?:index\.json|[a-f0-9]{16}-[a-f0-9]{16}\.(?:json|png|gif)))$/

function url(host) {
  return 'http://' + host + ':' + port + '/'
}
async function links(host) {
  const base = url(host)
  const response = await fetch(base + 'output/index.json', {
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  })
  if (!response.ok) throw Error('목록 HTTP ' + response.status)
  const { works, colors } = await response.json()
  if (!Array.isArray(works) || !Array.isArray(colors)) throw Error('프꾸 도안 목록이 아닙니다.')
  console.log((host === local ? '이 컴퓨터' : '같은 Wi-Fi') + '  ' + base)
  if (!works.length) console.log('  등록된 도안이 없습니다.')
  for (const work of works) {
    if (!/^[a-f0-9]{16}$/.test(work?.id)) continue
    try {
      if (args.includes('--links')) {
        for (const [name, ext] of [
          [work.book, 'json'],
          [work.preview, 'png'],
        ]) {
          const file = 'output/' + name
          if (!page.test(file) || !name.startsWith(work.id + '-') || !name.endsWith('.' + ext))
            throw Error('파일명 확인 필요')
          const res = await fetch(base + file, {
            method: 'HEAD',
            redirect: 'error',
            signal: AbortSignal.timeout(5000),
          })
          if (!res.ok) throw Error(name + ' HTTP ' + res.status)
        }
      }
      console.log('  ' + JSON.stringify(work.name) + ' · ' + work.count + '장  ' + base + '#' + work.id)
    } catch (e) {
      console.warn('  링크 확인 실패', JSON.stringify(work.name), e.message)
    }
  }
}

export async function listen(read, { includeLocal = true } = {}) {
  const servers = []
  for (const host of hosts) {
    if (!includeLocal && host === local) continue
    const server = createServer(async (req, res) => {
      const name = (req.url ?? '').split('?')[0].slice(1) || 'index.html'
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
      if (!page.test(name)) return res.writeHead(404).end()
      try {
        const bytes = await read(name)
        if (!bytes) return res.writeHead(404).end()
        res
          .writeHead(200, {
            'Content-Type': types[extname(name)],
            'Content-Length': bytes.length,
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff',
          })
          .end(bytes)
      } catch (e) {
        if (e.code !== 'ENOENT') console.error(name, e.message)
        res.writeHead(e.code === 'ENOENT' ? 404 : 500).end()
      }
    })
    try {
      await new Promise((ok, fail) => server.once('error', fail).listen(port, host, ok))
      servers.push(server)
    } catch (e) {
      console.error(url(host), e.message)
    }
  }
  if (hosts.length === 1) console.warn('사설 IPv4 주소가 없어 이 컴퓨터에서만 열립니다.')
  if (!servers.length && includeLocal) process.exitCode = 1
  return servers
}

export async function showLinks() {
  let found = 0
  for (const host of hosts) {
    try {
      await links(host)
      found++
    } catch (e) {
      console.warn(url(host), e.message)
    }
  }
  if (!found) process.exitCode = 1
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!args.includes('--links')) {
    const web = fileURLToPath(new URL('../../web/', import.meta.url))
    if (lstatSync(web).isSymbolicLink() || !lstatSync(join(web, 'index.html')).isFile())
      throw Error('배포본의 web 폴더를 확인하세요.')
    await listen((name) => {
      const file = join(web, name)
      if (lstatSync(join(web, name.split('/')[0])).isSymbolicLink() || !lstatSync(file).isFile()) return
      return readFileSync(file)
    })
  }
  await showLinks()
}
