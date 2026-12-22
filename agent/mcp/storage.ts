import {
  mkdirSync,
  readFileSync,
  existsSync,
  writeFileSync,
  renameSync,
  readdirSync,
  unlinkSync,
  statSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { isPasteLayer } from '../src/guide/paste'
import { pack, unpack, DEFAULT_BUDGET, MAX, type Layer } from '../src/model'
import { dir } from './runtime'

export const boards = resolve(dir, 'boards'),
  inbox = resolve(dir, 'inbox'),
  exportsDir = resolve(dir, 'exports')
for (const path of [boards, inbox, exportsDir]) mkdirSync(path, { recursive: true })
export const list = () =>
  readdirSync(boards)
    .filter((n) => n.endsWith('.json'))
    .map((n) => n.slice(0, -5))
type Settings = { budget: number; pasteOnly: boolean }
function decodeBoard(raw: string) {
  const doc = JSON.parse(raw)
  // Older .prev files contain the card alone.
  const layers = unpack(doc.card ?? doc)
  const budget =
    Number.isInteger(doc.budget) && doc.budget >= Math.max(1, layers.length) && doc.budget <= MAX
      ? Number(doc.budget)
      : Math.max(DEFAULT_BUDGET, layers.length)
  const pasteOnly = typeof doc.pasteOnly === 'boolean' ? doc.pasteOnly : layers.every(isPasteLayer)
  return { layers, revision: Number(doc.revision ?? 0), budget, pasteOnly }
}
export function read(board: string) {
  const path = resolve(boards, board + '.json')
  if (!existsSync(path))
    return { layers: [] as Layer[], revision: 0, budget: DEFAULT_BUDGET, pasteOnly: true }
  return decodeBoard(readFileSync(path, 'utf8'))
}
export function atomic(path: string, bytes: string | Buffer) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(tmp, bytes, { flag: 'wx', mode: 0o600 })
  renameSync(tmp, path)
}
export function commit(
  board: string,
  layers: Layer[],
  revision: number,
  options: Partial<Settings> & { undo?: boolean } = {},
) {
  const path = resolve(boards, board + '.json')
  const lock = path + '.lock'
  if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 60000) unlinkSync(lock)
  writeFileSync(lock, '', { flag: 'wx' })
  try {
    const previous = read(board)
    if (previous.revision !== revision)
      throw Error('다른 작업에서 보드를 수정했습니다. read로 다시 확인하세요.')
    const backup = path + '.prev'
    const next = options.undo
      ? decodeBoard(readFileSync(backup, 'utf8'))
      : {
          layers,
          budget: options.budget ?? previous.budget,
          pasteOnly: options.pasteOnly ?? previous.pasteOnly,
        }
    if (next.layers.length > next.budget)
      throw Error(
        '목표 ' + next.budget + '장 초과 · 현재 요청 ' + next.layers.length + '장. 레이어를 줄이세요.',
      )
    if (next.pasteOnly) {
      const invalid = next.layers.findIndex((l) => !isPasteLayer(l))
      if (invalid >= 0)
        throw Error(
          invalid + 1 + '번 레이어에 수동 설정이 있습니다. 원문이나 glyph, mark 항목으로 교체하세요.',
        )
    }
    const encode = (v: Settings & { layers: Layer[] }, rev: number) =>
      JSON.stringify({ revision: rev, card: pack(v.layers), budget: v.budget, pasteOnly: v.pasteOnly })
    const bytes = encode(next, revision + 1)
    atomic(backup, encode(previous, revision))
    atomic(path, bytes)
    return { layers: next.layers, budget: next.budget, pasteOnly: next.pasteOnly, revision: revision + 1 }
  } finally {
    unlinkSync(lock)
  }
}
