import plan from '../scripts/adb/probes.json' with { type: 'json' }

// The existing 50 full-width glyphs and a proportional Latin capital U.
export const validAdvance = (ch: string, width: number) =>
  Number.isFinite(width) && (ch === 'U' ? Math.abs(width - 0.774) <= 0.02 : Math.abs(width - 1) <= 0.02)
export const fittedAdvance = (ch: string, width: number) => ch === 'U' ? Math.round(width * 1000) / 1000 : 1

export type Sample = {
  ch: string
  w: number
  h: number
  cx: number
  cy: number
  advance: number
  measuredAdvance: number
  pivotX: number
  pivotY: number
  italicOrigin: number
  sdf: string
}
export type Atlas = { format: 'pkku-measured-1'; version: string; samples: Sample[] }
export const grid = 3

export function decodeAtlas(input: Atlas) {
  const expected = new Set(plan.chars)
  if (input.samples?.length === expected.size - 1) expected.delete('U')
  if (input.format !== 'pkku-measured-1' || !Array.isArray(input.samples) || input.samples.length !== expected.size)
    throw Error('1번 측정 결과 51자 또는 기존 50자가 필요합니다.')
  const result = new Map<string, Omit<Sample, 'sdf'> & { field: Float32Array }>()
  for (const { sdf, ...s } of input.samples) {
    if (
      typeof s.ch !== 'string' ||
      Array.from(s.ch).length !== 1 ||
      !expected.delete(s.ch) ||
      !Number.isInteger(s.w) ||
      !Number.isInteger(s.h) ||
      s.w < 11 ||
      s.h < 11 ||
      s.w > 130 ||
      s.h > 130 ||
      ![s.cx, s.cy, s.pivotX, s.pivotY, s.italicOrigin, s.advance].every(
        (n) => Number.isFinite(n) && Math.abs(n) < 160,
      ) ||
      !validAdvance(s.ch, s.measuredAdvance) ||
      s.advance !== fittedAdvance(s.ch, s.measuredAdvance) ||
      typeof sdf !== 'string' ||
      sdf.length > 210000
    )
      throw Error('측정값 형식 오류')
    const raw = atob(sdf)
    if (raw.length !== s.w * s.h * grid * grid) throw Error('거리 필드 크기 오류')
    result.set(s.ch, { ...s, field: Float32Array.from(raw, (c) => (c.charCodeAt(0) - 128) / 40) })
  }
  return result
}
