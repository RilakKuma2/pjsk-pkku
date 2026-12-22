/** Shared Android input transport and JP editor state checks for the ADB tools. */
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { execFileSync, spawn, type ChildProcessByStdio } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('./', import.meta.url))

export type Image = {
  width: number
  height: number
  data: Uint8ClampedArray
}

export function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export async function decodePng(bytes: Buffer): Promise<Image> {
  const img = await loadImage(bytes)
  const canvasEl = createCanvas(img.width, img.height)
  const ctx = canvasEl.getContext('2d')
  ctx.drawImage(img, 0, 0)
  const data = ctx.getImageData(0, 0, img.width, img.height).data
  return { width: img.width, height: img.height, data }
}

export function encodePng(im: Image): Buffer {
  const canvasEl = createCanvas(im.width, im.height)
  const ctx = canvasEl.getContext('2d')
  const imgData = ctx.createImageData(im.width, im.height)
  imgData.data.set(im.data)
  ctx.putImageData(imgData, 0, 0)
  return canvasEl.toBuffer('image/png')
}

export function build(directory: string): string {
  const isWin = process.platform === 'win32'
  const fallbackSdk = isWin
    ? join(process.env.LOCALAPPDATA || '.', 'Android', 'Sdk')
    : join(homedir(), 'Library', 'Android', 'sdk')
  const sdk = resolve(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || fallbackSdk)
  const java = resolve(process.env.JAVA_HOME || '/opt/homebrew/opt/openjdk@17')
  const lib = join(sdk, 'platforms', 'android-33', 'android.jar')
  const javac = join(java, 'bin', isWin ? 'javac.exe' : 'javac')
  const dex = join(sdk, 'build-tools', '35.0.0', isWin ? 'd8.bat' : 'd8')
  const jar = join(directory, 'input.jar')

  execFileSync(javac, ['--release', '8', '-cp', lib, '-d', directory, join(HERE, 'ProfileInput.java')], {
    stdio: 'inherit',
  })
  const d8Args = ['--min-api', '26', '--lib', lib, '--output', jar, join(directory, 'ProfileInput.class')]
  const env = { ...process.env, JAVA_HOME: java }
  if (isWin) {
    execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', dex, ...d8Args], { env, stdio: 'inherit' })
  } else {
    execFileSync(dex, d8Args, { env, stdio: 'inherit' })
  }
  return jar
}

export function rgb(
  im: Image,
  x: number,
  y: number,
  color: readonly [number, number, number],
  tolerance = 9,
): boolean {
  const i = (y * im.width + x) * 4
  const dr = Math.abs(im.data[i] - color[0])
  const dg = Math.abs(im.data[i + 1] - color[1])
  const db = Math.abs(im.data[i + 2] - color[2])
  return Math.max(dr, dg, db) <= tolerance
}

export const WHITE = [255, 255, 255] as const
export const MINT = [119, 238, 221] as const
export const DARK = [68, 68, 102] as const

export function panel(im: Image): boolean {
  return (
    rgb(im, 50, 500, [235, 235, 242]) &&
    rgb(im, 355, 370, [209, 209, 220]) &&
    rgb(im, 940, 340, WHITE) &&
    (rgb(im, 572, 506, WHITE) || rgb(im, 456, 506, WHITE))
  )
}

export function canvas(im: Image): boolean {
  return rgb(im, 805, 500, MINT) && rgb(im, 900, 500, MINT) && rgb(im, 60, 400, [109, 109, 146], 20)
}

/** Matches OpenCV cv2.inRange BGR (163,110,248)..(180,130,255) + 8-connected components. */
export function handles(im: Image): [number, number][] {
  const { width: w, height: h, data } = im
  const total = w * h
  const mask = new Uint8Array(total)
  for (let p = 0; p < total; p++) {
    const i = p * 4
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    if (r >= 248 && r <= 255 && g >= 110 && g <= 130 && b >= 163 && b <= 180) mask[p] = 1
  }

  const visited = new Uint8Array(total)
  const queue = new Int32Array(total)
  const result: [number, number][] = []

  for (let start = 0; start < total; start++) {
    if (!mask[start] || visited[start]) continue
    let head = 0
    let tail = 0
    queue[tail++] = start
    visited[start] = 1
    let minX = start % w
    let maxX = minX
    let minY = (start / w) | 0
    let maxY = minY
    let count = 0

    while (head < tail) {
      const idx = queue[head++]
      const x = idx % w
      const y = (idx / w) | 0
      count++
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y

      const y0 = y > 0 ? y - 1 : 0
      const y1 = y < h - 1 ? y + 1 : h - 1
      const x0 = x > 0 ? x - 1 : 0
      const x1 = x < w - 1 ? x + 1 : w - 1
      for (let ny = y0; ny <= y1; ny++) {
        const rowOffset = ny * w
        for (let nx = x0; nx <= x1; nx++) {
          const nIdx = rowOffset + nx
          if (mask[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1
            queue[tail++] = nIdx
          }
        }
      }
    }

    const bw = maxX - minX + 1
    const bh = maxY - minY + 1
    if (bw >= 21 && bw <= 26 && bh >= 21 && bh <= 26 && count > 145) {
      result.push([minX + bw / 2, minY + bh / 2])
    }
  }
  return result
}

export function sleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms))
}

export class Device {
  readonly adb: string[]
  readonly remote: string
  readonly out: string
  private proc: ChildProcessByStdio<Writable, Readable, null> | null = null
  private lines: string[] = []
  private waiters: Array<(line: string) => void> = []

  constructor(serial: string, out: string) {
    this.adb = ['adb', '-s', serial]
    this.remote = `/data/local/tmp/pkku-${process.pid}.jar`
    this.out = out
  }

  private pushLine(line: string) {
    const waiter = this.waiters.shift()
    if (waiter) waiter(line)
    else this.lines.push(line)
  }

  async start(): Promise<void> {
    const tmp = mkdtempSync(join(this.out || tmpdir(), 'pkku-build-'))
    try {
      const jar = build(tmp)
      execFileSync(this.adb[0], [...this.adb.slice(1), 'push', jar, this.remote], { stdio: 'inherit' })
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }

    this.proc = spawn(
      this.adb[0],
      [...this.adb.slice(1), 'shell', '-T', `CLASSPATH=${this.remote} app_process /system/bin ProfileInput`],
      { stdio: ['pipe', 'pipe', 'inherit'] },
    )
    let buf = ''
    this.proc.stdout.setEncoding('utf8')
    this.proc.stdout.on('data', (chunk: string) => {
      buf += chunk
      let nl = buf.indexOf('\n')
      while (nl >= 0) {
        this.pushLine(buf.slice(0, nl).trim())
        buf = buf.slice(nl + 1)
        nl = buf.indexOf('\n')
      }
    })
    this.proc.stdout.on('end', () => {
      if (buf.length) {
        this.pushLine(buf.trim())
        buf = ''
      }
      this.pushLine('')
    })
    this.proc.stdout.on('error', () => {
      this.pushLine('')
    })
    await this.reply('READY')
  }

  async close(): Promise<void> {
    const proc = this.proc
    if (proc) {
      if (proc.exitCode === null && proc.signalCode === null) {
        try {
          proc.stdin.write('quit\n')
        } catch {
          // Ignore broken pipe when process has already exited.
        }
        await new Promise<void>((done) => {
          const timer = setTimeout(() => {
            proc.kill()
            done()
          }, 4000)
          proc.once('exit', () => {
            clearTimeout(timer)
            done()
          })
        })
      }
    }
    try {
      execFileSync(this.adb[0], [...this.adb.slice(1), 'shell', 'rm', '-f', this.remote], { timeout: 8000 })
    } catch {
      // Best-effort remote temp jar cleanup.
    }
  }

  private nextLine(timeoutMs = 8000): Promise<string> {
    if (this.lines.length) return Promise.resolve(this.lines.shift()!)
    return new Promise((done, fail) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.indexOf(onLine)
        if (idx >= 0) this.waiters.splice(idx, 1)
        fail(new Error('ADB 응답 시간 초과'))
      }, timeoutMs)
      const onLine = (line: string) => {
        clearTimeout(timer)
        done(line)
      }
      this.waiters.push(onLine)
    })
  }

  async reply(expected = 'OK', timeoutMs = 8000): Promise<void> {
    const got = await this.nextLine(timeoutMs)
    requireCondition(got === expected, got || '입력 연결 종료')
  }

  async send(command: string): Promise<void> {
    requireCondition(this.proc, '입력 연결이 시작되지 않았습니다.')
    await new Promise<void>((done, fail) => {
      this.proc!.stdin.write(command + '\n', (err) => (err ? fail(err) : done()))
    })
    await this.reply()
  }

  async screen(): Promise<Image> {
    throw new Error('screen() must be implemented by subclass')
  }

  async wait(test: (im: Image) => boolean, name: string, delaySec = 0.06): Promise<Image> {
    await sleep(delaySec * 1000)
    let im!: Image
    for (let i = 0; i < 9; i++) {
      im = await this.screen()
      if (test(im)) return im
      await sleep(90)
    }
    throw new Error(`${name} 확인 실패, 선택점 ${JSON.stringify(handles(im))}`)
  }
}
