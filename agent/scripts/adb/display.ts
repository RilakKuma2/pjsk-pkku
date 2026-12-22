/** Check the actual ADB capture, or explicitly configure one BlueStacks Air instance. */
import { execFileSync } from 'node:child_process'
import { chmodSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sleep } from './pkkuDevice'

export const SIZE = [1920, 1080] as const
export const DPI = 240
export const CONF = '/Users/Shared/Library/Application Support/BlueStacks/bluestacks.conf'
export const APP = '/Applications/BlueStacks.app'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function adb(serial: string, args: string[], timeoutMs = 12000): Buffer {
  return execFileSync('adb', ['-s', serial, ...args], {
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  })
}

export function validateWmOutput(info: string): void {
  const sizes = [...info.matchAll(/size: (\d+)x(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const)
  const densities = [...info.matchAll(/density: (\d+)/g)].map((m) => Number(m[1]))
  const okSize = (w: number, h: number) =>
    (w === SIZE[0] && h === SIZE[1]) || (w === SIZE[1] && h === SIZE[0])
  if (!sizes.length || !densities.length || sizes.some(([w, h]) => !okSize(w, h)) || densities.at(-1) !== DPI) {
    throw new Error(`1920×1080 / 240dpi 필요. 현재 ${JSON.stringify(sizes.slice(-1))} ${JSON.stringify(densities.slice(-1))}`)
  }
  if (!info.includes('package:')) {
    throw new Error('일본판 앱 com.sega.pjsekai 설치 필요')
  }
}

export function verify(serial: string, capture = true): void {
  const info = adb(serial, ['shell', 'wm size; wm density; pm path com.sega.pjsekai']).toString('utf8')
  validateWmOutput(info)
  if (capture) {
    const png = adb(serial, ['exec-out', 'screencap', '-p'])
    if (
      png.length < 24 ||
      !png.subarray(0, 8).equals(PNG_MAGIC) ||
      png.readUInt32BE(16) !== SIZE[0] ||
      png.readUInt32BE(20) !== SIZE[1]
    ) {
      throw new Error('실제 캡처가 1920×1080이 아닙니다. 앱플레이어 자체 해상도를 확인하세요.')
    }
  }
}

export function running(): Array<[pid: number, instance: string | undefined]> {
  const rows = execFileSync('ps', ['-ax', '-o', 'pid=,command='], { encoding: 'utf8' })
  const found: Array<[number, string | undefined]> = []
  const re = /^\s*(\d+) (?:.+)\/BlueStacks\.app\/Contents\/MacOS\/BlueStacks(?: --instance (\S+))?.*$/gm
  for (const m of rows.matchAll(re)) found.push([Number(m[1]), m[2]])
  return found
}

function parseConf(raw: string): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const m of raw.matchAll(/^([^=]+)="([^"]*)"$/gm)) fields[m[1]] = m[2]
  return fields
}

export function port(instance: string): string {
  const fields = parseConf(readFileSync(CONF, 'utf8'))
  const prefix = `bst.instance.${instance}.`
  if (!(prefix + 'display_name' in fields)) throw new Error('지정된 인스턴스를 찾을 수 없습니다.')
  const p = Number(fields[prefix + 'status.adb_port'] || fields[prefix + 'adb_port'])
  if (!Number.isInteger(p) || p <= 0 || p >= 65536) throw new Error('ADB 포트를 확인하세요.')
  return `127.0.0.1:${p}`
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export async function air(instance: string, serial: string): Promise<void> {
  if (!/^[A-Za-z0-9_]+$/.test(instance) || port(instance) !== serial) {
    throw new Error('인스턴스와 ADB 주소가 일치하지 않습니다.')
  }
  const players = running()
  if (players.length && (players.length !== 1 || players[0][1] !== instance)) {
    throw new Error('다른 BlueStacks 창을 종료한 후 다시 시도하세요.')
  }
  const prefix = `bst.instance.${instance}.`
  const wanted: Record<string, number> = {
    fb_width: 1920,
    fb_height: 1080,
    dpi: 240,
    custom_resolution_selected: 1,
  }

  const prepare = (raw: string): string => {
    let updated = raw
    for (const [key, value] of Object.entries(wanted)) {
      const name = prefix + key
      const line = `${name}="${value}"`
      const re = new RegExp(`^${escapeRegExp(name)}="[^"]*"`, 'gm')
      const matches = updated.match(re)
      if (!matches) {
        if (key === 'custom_resolution_selected') {
          updated = `${updated.replace(/\n+$/, '')}\n${line}\n`
        } else {
          throw new Error(`설정 항목 확인 필요 ${name}`)
        }
      } else if (matches.length !== 1) {
        throw new Error(`설정 항목 확인 필요 ${name}`)
      } else {
        updated = updated.replace(re, line)
      }
    }
    return updated
  }

  const before = readFileSync(CONF, 'utf8')
  const beforeLines = new Set(before.split(/\r?\n/))
  if (
    players.length &&
    Object.entries(wanted).every(
      ([k, v]) => k === 'custom_resolution_selected' || beforeLines.has(`${prefix}${k}="${v}"`),
    )
  ) {
    verify(serial)
    return
  }
  prepare(before) // Validate all keys before closing a player.
  if (players.length) {
    process.kill(players[0][0], 'SIGTERM')
    for (let i = 0; i < 60; i++) {
      if (!running().length) break
      await sleep(500)
    }
    if (running().length) throw new Error('기존 인스턴스 종료 대기 시간 초과')
    execFileSync('adb', ['disconnect', serial], { timeout: 8000 })
  }
  try {
    const raw = readFileSync(CONF, 'utf8')
    const updated = prepare(raw)
    if (updated !== raw) {
      if (running().length || readFileSync(CONF, 'utf8') !== raw) throw new Error('설정 변경 충돌')
      const temp = join(dirname(CONF), `.pkku-display-${process.pid}.tmp`)
      const mode = statSync(CONF).mode & 0o777
      writeFileSync(temp, updated, { flag: 'wx', encoding: 'utf8' })
      chmodSync(temp, mode)
      renameSync(temp, CONF)
    }
  } finally {
    if (!running().length) {
      execFileSync('open', ['-n', '-a', APP, '--args', '--instance', instance])
    }
  }
  for (let i = 0; i < 50; i++) {
    await sleep(2000)
    try {
      const current = port(instance)
      try {
        execFileSync('adb', ['connect', current], { timeout: 4000, stdio: 'ignore' })
      } catch {
        // Retry on next poll.
      }
      if (adb(current, ['shell', 'getprop', 'sys.boot_completed'], 4000).toString('utf8').trim() === '1') {
        verify(current)
        console.log('BlueStacks Air', instance, current)
        return
      }
    } catch (e) {
      console.log(String(e))
    }
  }
  throw new Error('재시작 후 ADB 연결과 화면 확인 필요')
}

function parseArgs(argv: string[]) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('사용법: display.ts --serial <host:port> [--configure-air <INSTANCE>]')
    process.exit(0)
  }
  let serial: string | undefined
  let configureAir: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--serial' && i + 1 < argv.length) serial = argv[++i]
    else if (a === '--configure-air' && i + 1 < argv.length) configureAir = argv[++i]
    else throw new Error(`알 수 없는 인수: ${a}`)
  }
  if (!serial) throw new Error('--serial <host:port> 인수가 필요합니다.')
  return { serial, configureAir }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2))
    if (args.configureAir) await air(args.configureAir, args.serial)
    else verify(args.serial)
    console.log('1920×1080 / 240dpi, JP, PNG OK')
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exitCode = 1
  }
}
