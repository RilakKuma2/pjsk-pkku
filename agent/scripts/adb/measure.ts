/** Collect one disposable JP custom-profile text probe at a time. Never saves the profile. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import plan from './probes.json' with { type: 'json' }
import { isDeepStrictEqual } from 'node:util'
import { fileName, glyphProbes, holdouts, probeCount, supportedPlan } from './probePlan'
import * as display from './display'
import * as ui from './pkkuDevice'
import type { Image } from './pkkuDevice'

const HERE = fileURLToPath(new URL('./', import.meta.url))
export const OUT = resolve(HERE, '../../local/calibration/jp1')
const required: (condition: unknown, message: string) => asserts condition = ui.requireCondition

/** Exact 2x2 area downsample (matches 1920x1080 -> 960x540 INTER_AREA). */
export function small(im: Image): Image {
  if (im.width === 960 && im.height === 540) return im
  const sw = im.width >> 1
  const sh = im.height >> 1
  const out = new Uint8ClampedArray(sw * sh * 4)
  const src = im.data
  const rowStride = im.width * 4
  for (let y = 0; y < sh; y++) {
    const sy = y * 2 * rowStride
    for (let x = 0; x < sw; x++) {
      const a = sy + x * 8
      const b = a + 4
      const c = a + rowStride
      const d = c + 4
      const o = (y * sw + x) * 4
      out[o] = (src[a] + src[b] + src[c] + src[d] + 2) >> 2
      out[o + 1] = (src[a + 1] + src[b + 1] + src[c + 1] + src[d + 1] + 2) >> 2
      out[o + 2] = (src[a + 2] + src[b + 2] + src[c + 2] + src[d + 2] + 2) >> 2
      out[o + 3] = (src[a + 3] + src[b + 3] + src[c + 3] + src[d + 3] + 2) >> 2
    }
  }
  return { width: sw, height: sh, data: out }
}

export function editor(m: Image): boolean {
  return ui.canvas(m) && ui.rgb(m, 805, 46, ui.WHITE, 20)
}

export function blank(m: Image): boolean {
  if (!editor(m)) return false
  const { width, data } = m
  for (let y = 100; y < 440; y++) {
    const row = y * width
    for (let x = 150; x < 930; x++) {
      const i = (row + x) * 4
      if (data[i] < 249 || data[i + 1] < 249 || data[i + 2] < 249) return false
    }
  }
  return true
}

/** Crop [184:896, 280:1880] (1600x712) and mask four 20x20 corners white. */
export function cropPatch(image: Image): Image {
  const pw = 1600
  const ph = 712
  const out = new Uint8ClampedArray(pw * ph * 4)
  for (let y = 0; y < ph; y++) {
    const srcStart = ((y + 184) * image.width + 280) * 4
    out.set(image.data.subarray(srcStart, srcStart + pw * 4), y * pw * 4)
  }
  for (const cx of [0, 1580]) {
    for (const cy of [0, 692]) {
      for (let y = cy; y < cy + 20; y++) {
        for (let x = cx; x < cx + 20; x++) {
          const i = (y * pw + x) * 4
          out[i] = 255
          out[i + 1] = 255
          out[i + 2] = 255
          out[i + 3] = 255
        }
      }
    }
  }
  return { width: pw, height: ph, data: out }
}

export function inkCount(patch: Image): number {
  let count = 0
  const { width, height, data } = patch
  for (let y = 5; y < height - 5; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (data[(row + x) * 4 + 1] < 170) count++
    }
  }
  return count
}

export class ProbeDevice extends ui.Device {
  async touch(...points: Array<[number, number]>): Promise<void> {
    required(
      points.every(([x, y]) => x > 0 && x < 960 && y > 0 && y < 540 && !(x >= 775 && y >= 476)),
      '화면 밖 또는 저장 영역',
    )
    const coords = points.map(([x, y]) => `${(2 * x).toFixed(4)} ${(2 * y).toFixed(4)}`).join(' ')
    await this.send('touch ' + coords)
  }

  async raw(): Promise<Image> {
    // Retry only reads. Never retry a tap when the UI state is uncertain.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const data = execFileSync(this.adb[0], [...this.adb.slice(1), 'exec-out', 'screencap', '-p'], {
          timeout: 10000,
          maxBuffer: 64 * 1024 * 1024,
        })
        if (data.length) {
          const im = await ui.decodePng(data)
          required(im.width === 1920 && im.height === 1080, '캡처 해상도 변경')
          return im
        }
      } catch (e) {
        if (attempt === 2) throw e
      }
      await ui.sleep(150)
    }
    throw new Error('캡처를 읽을 수 없습니다.')
  }

  override async screen(): Promise<Image> {
    return small(await this.raw())
  }

  async inputProbe(text: string): Promise<Image> {
    required(text.length > 0 && Buffer.byteLength(text, 'utf16le') <= 120, '60자 초과')
    await this.touch([60, 415])
    const im = await this.wait(ui.panel, '문자 편집')
    required(
      ui.rgb(im, 834, 363, ui.MINT) &&
        ui.rgb(im, 456, 418, ui.WHITE) &&
        ui.rgb(im, 456, 462, ui.WHITE) &&
        ui.rgb(im, 572, 506, ui.WHITE) &&
        ui.rgb(im, 834, 418, ui.DARK) &&
        ui.rgb(im, 834, 462, ui.DARK),
      '1번 기본 텍스트 설정 확인 필요',
    )
    await this.touch([125, 420])
    const code = Buffer.from(text, 'utf8').toString('base64')
    for (let i = 0; i < 10; i++) {
      await ui.sleep(140)
      try {
        await this.send('text64 ' + code)
        break
      } catch (e) {
        if (i === 9) throw e
      }
    }
    await this.send('accept64 ' + code)
    await this.wait(ui.panel, '입력 완료', 0.25)
    await this.touch([940, 340])
    await this.wait((m) => editor(m) && !blank(m), '측정 문자열 적용', 0.32)
    await this.touch([157, 109]) // Safe background outside the centred probe.
    await this.wait((m) => editor(m) && !ui.handles(m).length, '선택 해제', 0.18)
    const image = await this.raw()
    const preview = small(image)
    required(editor(preview) && !blank(preview) && !ui.handles(preview).length, '캡처 직전 화면 변경')
    const patch = cropPatch(image)
    // A single Undo belongs only to the layer we just added.
    required(ui.rgb(preview, 146, 500, ui.WHITE, 15), '되돌리기 버튼 비활성')
    display.verify(this.adb[this.adb.length - 1], false)
    await this.touch([160, 500])
    await this.wait(blank, '측정 레이어 되돌리기', 0.25)
    return patch
  }
}

export function probes(): Array<[n: number, ch: string, text: string]> {
  return [...glyphProbes, ...holdouts].sort((a, b) => a.n - b.n).map(({ n, ch, text }) => [n, ch, text])
}

export type CollectArgs = {
  serial: string
  out: string
  start: number
  until: number
  redo: boolean
}

export async function collect(args: CollectArgs): Promise<void> {
  const out = resolve(args.out)
  mkdirSync(out, { recursive: true })
  display.verify(args.serial)
  const d = new ProbeDevice(args.serial, out)
  const manifest = join(out, 'session.json')
  const version = display
    .adb(args.serial, ['shell', 'dumpsys package com.sega.pjsekai | grep versionName'])
    .toString('utf8')
    .trim()
  required(version.startsWith('versionName='), '일본판 버전 확인 필요')
  const session = { plan, screen: [1920, 1080, 240], serial: args.serial, version }
  if (existsSync(manifest)) {
    const previous = JSON.parse(readFileSync(manifest, 'utf8'))
    required(
      supportedPlan(previous.plan) && isDeepStrictEqual({ ...previous, plan }, session),
      '이전 세션과 기기, 버전 또는 측정 조건이 다릅니다. 새 --out 폴더를 지정하세요.',
    )
  } else {
    writeFileSync(manifest, JSON.stringify(session, null, 2), 'utf8')
  }
  try {
    await d.start()
    await d.send('check')
    await d.wait(blank, '레이어 표시 OFF인 흰색 빈 프꾸 화면')
    const failed: number[] = []
    for (const [n, ch, text] of probes()) {
      if (n < args.start || n > args.until) continue
      const path = join(out, fileName(n))
      if (existsSync(path) && !args.redo) {
        try {
          const cached = await ui.decodePng(readFileSync(path))
          if (cached.width === 1600 && cached.height === 712) continue
        } catch {
          // Recapture unreadable cached file.
        }
      }
      display.verify(args.serial, false)
      await d.wait(blank, '빈 편집 화면')
      console.log(`${String(n).padStart(2, '0')} ${ch || '검증'} ${text}`)
      const patch = await d.inputProbe(text)
      if (inkCount(patch) <= 80) {
        console.error('빈 결과 · 다시 측정 필요', n)
        failed.push(n)
        continue
      }
      const tmp = join(out, `${String(n).padStart(2, '0')}.tmp.png`)
      try {
        writeFileSync(tmp, ui.encodePng(patch))
        renameSync(tmp, path)
      } catch (e) {
        console.error(n, e)
        failed.push(n)
      }
    }
    if (failed.length) throw new Error(`기록 실패 · 재측정 필요 ${JSON.stringify(failed)}`)
  } catch (e) {
    try {
      writeFileSync(join(out, 'interrupted.png'), ui.encodePng(await d.raw()))
    } catch {
      // Best-effort diagnostic snapshot.
    }
    throw e
  } finally {
    await d.close()
  }
}

function parseArgs(argv: string[]): CollectArgs {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(`사용법: measure.ts --serial <host:port> [--out <dir>] [--start 1] [--until ${probeCount}] [--redo]`)
    process.exit(0)
  }
  let serial: string | undefined
  let out = OUT
  let start = 1
  let until = probeCount
  let redo = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--serial' && i + 1 < argv.length) serial = argv[++i]
    else if (a === '--out' && i + 1 < argv.length) out = argv[++i]
    else if (a === '--start' && i + 1 < argv.length) start = Number(argv[++i])
    else if (a === '--until' && i + 1 < argv.length) until = Number(argv[++i])
    else if (a === '--redo') redo = true
    else throw new Error(`알 수 없는 인수: ${a}`)
  }
  if (!serial) throw new Error('--serial <host:port> 인수가 필요합니다.')
  if (!Number.isInteger(start) || !Number.isInteger(until) || start < 1 || start > until || until > probeCount) {
    throw new Error(`1~${probeCount} 범위만 사용하세요.`)
  }
  return { serial, out, start, until, redo }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2))
    await collect(args)
    const out = resolve(args.out)
    const missing = glyphProbes.filter(({ n }) => !existsSync(join(out, fileName(n))))
    if (!missing.length) {
      const { measure: runCalibrate } = await import('../calibrate')
      await runCalibrate(out)
    } else if (args.until === probeCount) {
      throw Error('실측 PNG 누락 · 추가 측정 필요 ' + missing.map(({ n }) => n).join(', '))
    }
  } catch (e) {
    console.error('측정 중지 · ' + (e instanceof Error ? e.message : String(e)))
    process.exitCode = 1
  }
}
