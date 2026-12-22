// Compare two renderings of identical layer data, with no game input or uploads.
import { createCanvas } from '@napi-rs/canvas'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import '../mcp/runtime'
import { installMeasured, measuredMode, resolveGlyph } from '../src/fontData'
import { fitGlyph } from '../src/lettering'
import { create, unpack, type Layer } from '../src/model'
import { layout } from '../src/text'
import { render } from '../src/renderer'
import { fileName, glyphProbes, holdouts } from './adb/probePlan'
import { type Atlas } from '../src/measured'
import { defaultDir, pixels } from './calibrate'

const dir = process.env.PKKU_CAPTURE_DIR ? resolve(process.env.PKKU_CAPTURE_DIR) : defaultDir
const atlas: Atlas = JSON.parse(readFileSync(resolve(dir, 'atlas.json'), 'utf8'))
installMeasured(atlas, 'capture')
const raw = process.env.PKKU_MEASURED_MODE === 'capture'
const compareModes = !raw && atlas.version === 'versionName=7.2.0'
const report = raw ? 'comparison-capture' : 'comparison'
const probes = glyphProbes.filter(({ ch }) => resolveGlyph(1, ch))
const angles = [-169, -111, -73, -17, 0, 23, 58, 90, 143]
const layer = (text: string, outlineSize = 0): Layer => ({
  ...create('texts'),
  text,
  outlineSize,
  outlineColorId: 1,
})
const cases: { group: string; name: string; layers: Layer[]; game?: Uint8ClampedArray }[] = []
const errors: string[] = []
for (const { ch } of probes) {
  if (compareModes)
    for (const deg of angles) {
      cases.push({
        group: 'sweep',
        name: ch + ' ' + deg,
        layers: [layer('<size=125><rotate=' + deg + '>' + ch)],
      })
    }
  cases.push({ group: 'fit', name: ch, layers: [] })
  for (const [group, tag] of Object.entries({
    base: '',
    scale: '<scale=1.64>',
    flip: '<scale=-1>',
    italic: '<i angle=-65>',
    rotate: '<rotate=-32>',
    outline: '',
  }))
    cases.push({ group, name: ch, layers: [layer('<size=133>' + tag + ch, group === 'outline' ? 0.35 : 0)] })
}
for (const { n, text } of holdouts) {
  const file = resolve(dir, fileName(n))
  try {
    cases.push({ group: 'holdout', name: text, layers: [layer(text)], game: await pixels(file) })
  } catch (e) {
    errors.push(String(e))
  }
}
for (const path of process.argv.slice(2)) {
  try {
    cases.push({
      name: basename(path),
      group: 'picture',
      layers: unpack(JSON.parse(readFileSync(path, 'utf8'))),
    })
  } catch (e) {
    errors.push(String(e))
  }
}
const small = createCanvas(800, 356),
  full = createCanvas(1600, 712)
function mask(data: Uint8ClampedArray, threshold: number, edge: number) {
  const out = new Uint8Array(data.length / 4)
  for (let i = edge; i < out.length - edge; i++)
    out[i] = +(Math.min(data[4 * i], data[4 * i + 1], data[4 * i + 2]) < threshold)
  return out
}
function draw(c: (typeof cases)[number]) {
  const canvas = c.game || c.group === 'probe' || c.group === 'picture' ? full : small
  const layers =
    c.group === 'fit'
      ? [
          fitGlyph({
            glyph: c.name,
            x: 915,
            y: 406.5,
            w: 215,
            h: '─一ー'.includes(c.name) ? 30 : 178,
            centerInk: true,
          }),
        ]
      : c.layers
  const state = render(canvas as unknown as HTMLCanvasElement, layers)
  if (state.missing.length) throw Error(state.missing.join(','))
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
  return {
    mask: mask(data, c.group === 'picture' ? 240 : 170, c.game || c.group === 'probe' ? 1600 * 5 : 0),
    rgb: c.group === 'picture' ? data : undefined,
  }
}
// Principal direction of the coloured pixels, modulo 180 degrees. Round
// and near-symmetric marks have no stable long axis, so leave them out.
function axis(n: number, x: number, y: number, xx: number, xy: number, yy: number) {
  const u = xx - (x * x) / n,
    v = yy - (y * y) / n,
    c = 2 * (xy - (x * y) / n)
  if (u + v <= 0 || Math.hypot(u - v, c) < 0.6 * (u + v)) return
  return (0.5 * Math.atan2(c, u - v) * 180) / Math.PI
}
function compare(a: Uint8Array, b: Uint8Array) {
  let union = 0,
    both = 0,
    ax = 0,
    ay = 0,
    bx = 0,
    by = 0,
    axx = 0,
    axy = 0,
    ayy = 0,
    bxx = 0,
    bxy = 0,
    byy = 0,
    na = 0,
    nb = 0
  const width = a.length === 800 * 356 ? 800 : 1600
  for (let i = 0; i < a.length; i++) {
    if (!(a[i] | b[i])) continue
    union++
    both += a[i] & b[i]
    const x = i % width,
      y = Math.floor(i / width)
    if (a[i]) {
      ax += x
      ay += y
      axx += x * x
      axy += x * y
      ayy += y * y
      na++
    }
    if (b[i]) {
      bx += x
      by += y
      bxx += x * x
      bxy += x * y
      byy += y * y
      nb++
    }
  }
  if (!na || !nb) throw Error('비어 있는 비교 화면')
  const first = axis(na, ax, ay, axx, axy, ayy),
    second = axis(nb, bx, by, bxx, bxy, byy)
  const delta = first === undefined || second === undefined ? undefined : Math.abs(first - second)
  const axisError = delta === undefined ? undefined : Math.min(delta, 180 - delta)
  return {
    both,
    union,
    axisError,
    iou: (100 * both) / union,
    offset: Math.hypot(ax / na - bx / nb, ay / na - by / nb),
  }
}
// Compare calibration inputs separately. They are not independent validation.
const training = []
for (const { n, ch, text } of probes) {
  const item = { name: ch, group: 'probe', layers: [layer(text)] }
  try {
    const game = mask(await pixels(resolve(dir, fileName(n))), 170, 1600 * 5)
    training.push({ item, game, ref: compareModes ? draw(item).mask : undefined })
  } catch (e) {
    errors.push(ch + String(e))
  }
}
const records = cases.map((c) => {
  try {
    return compareModes ? draw(c) : undefined
  } catch (e) {
    errors.push(c.name + String(e))
    return undefined
  }
})
// Compare the actual paste tag pivot separately from rotating the fitted
// object. The latter can have a horizontal scale and shear at the same time.
function geometry(ch: string, deg: number) {
  const ctx = small.getContext('2d') as unknown as CanvasRenderingContext2D
  const tag = layer('<size=125><rotate=' + deg + '>' + ch)
  const { x, y, g } = layout(ctx, tag).placements[0]
  const fit = fitGlyph({
    glyph: ch,
    x: 913.25,
    y: 401.75,
    w: 215.36,
    h: '─一ー'.includes(ch) ? 30.1 : 178.24,
    italic: -35,
    deg,
    centerInk: true,
  })
  const placed = layout(ctx, fit).placements[0]
  return {
    x,
    y,
    angle: g.rotate,
    text: fit.text,
    object: fit.objectData,
    fittedX: placed.x,
    fittedY: placed.y,
  }
}
const pivots = []
if (compareModes)
  for (const { ch } of probes)
    for (const deg of angles) {
      try {
        pivots.push({ ch, deg, ref: geometry(ch, deg) })
      } catch (e) {
        errors.push(ch + ' ' + deg + ' ' + String(e))
      }
    }
installMeasured(atlas, raw ? 'capture' : 'reference')
const advances = atlas.samples.map(({ ch, advance, measuredAdvance }) => ({
  ch,
  measuredAdvance,
  advance,
  reference: compareModes ? resolveGlyph(1, ch)?.width : undefined,
}))
const transforms = []
for (const { ch, deg, ref } of pivots) {
  try {
    const test = geometry(ch, deg)
    transforms.push({
      ch,
      deg,
      pivotError: Math.hypot(test.x - ref.x, test.y - ref.y),
      angleError: (Math.abs(test.angle - ref.angle) * 180) / Math.PI,
      sameFit:
        test.text === ref.text &&
        JSON.stringify(test.object) === JSON.stringify(ref.object) &&
        test.fittedX === ref.fittedX &&
        test.fittedY === ref.fittedY,
    })
  } catch (e) {
    errors.push(ch + ' ' + deg + ' ' + String(e))
  }
}
type Score = ReturnType<typeof compare>
const results: {
  group: string
  name: string
  reference?: Score
  gameVsMeasured?: Score
  gameVsReference?: Score
  colorError?: number
}[] = []
for (const [i, c] of cases.entries()) {
  const ref = records[i]
  if (!ref && !c.game) continue
  try {
    const test = draw(c)
    const game = c.game ? mask(c.game, 170, 1600 * 5) : undefined
    let colorError
    if (ref?.rgb && test.rgb) {
      let sum = 0,
        n = 0
      for (let k = 0; k < ref.mask.length; k++)
        if (ref.mask[k] || test.mask[k]) {
          for (let j = 0; j < 3; j++) sum += Math.abs(test.rgb[k * 4 + j] - ref.rgb[k * 4 + j])
          n += 3
        }
      colorError = sum / n
    }
    results.push({
      group: c.group,
      name: c.name,
      reference: ref && compare(ref.mask, test.mask),
      colorError,
      gameVsMeasured: game && compare(game, test.mask),
      gameVsReference: game && ref && compare(game, ref.mask),
    })
  } catch (e) {
    errors.push(c.name + String(e))
  }
}
for (const { item, game, ref } of training) {
  try {
    const test = draw(item).mask
    results.push({
      group: 'probe',
      name: item.name,
      reference: ref && compare(ref, test),
      gameVsMeasured: compare(game, test),
      gameVsReference: ref && compare(game, ref),
      colorError: undefined,
    })
  } catch (e) {
    errors.push(item.name + String(e))
  }
}
const percent = (n?: number) => (n === undefined ? '—' : n.toFixed(2) + '%')
const summary = [
  '# 1번 글꼴 실측 비교',
  '',
  atlas.version +
    ' · 1920×1080 · 240dpi · ' +
    (measuredMode === 'reference' ? '캡처 보정 적용' : '캡처 기준'),
  '',
  '기준은 보정 전 캡처이며 실측은 현재 모드로 그린 결과다. 보정 전후 차이는 정확도와 구분한다. 채색 영역의 교집합 합계를 합집합 합계로 나눴다. 색상이나 문자 형태가 완전히 일치하는 비율을 뜻하지 않는다.',
  '',
  '| 항목 | 수 | 기준과 실측 | 게임과 실측 | 게임과 기준 |',
  '|---|---:|---:|---:|---:|',
]
const labels: Record<string, string> = {
  sweep: '9가지 회전각',
  base: '기본',
  scale: '가로 1.64배',
  flip: '좌우 반전',
  italic: '기울임 −65',
  rotate: '회전 −32°',
  outline: '외곽선 35%',
  fit: '같은 MCP 목표 크기로 각각 배치',
  picture: '입력한 도안',
  holdout: '별도 검증 문구',
  probe: '측정에 사용한 문구',
}
for (const group of new Set(results.map((r) => r.group))) {
  const rows = results.filter((r) => r.group === group)
  const cells = [labels[group], String(rows.length)]
  for (const key of ['reference', 'gameVsMeasured', 'gameVsReference'] as const) {
    const stats = rows.flatMap((r) => (r[key] ? [{ name: r.name, ...r[key] }] : []))
    if (!stats.length) {
      cells.push('—')
      continue
    }
    const sum = stats.reduce((v, s) => v + s.both, 0) / stats.reduce((v, s) => v + s.union, 0)
    cells.push(percent(sum * 100))
    const worst = stats.sort((a, b) => a.iou - b.iou)[0]
    console.log(
      group,
      key,
      stats.length,
      (100 * sum).toFixed(3) + '%',
      'mean centroid px',
      (stats.reduce((v, s) => v + s.offset, 0) / stats.length).toFixed(2),
      'worst',
      worst.name,
      worst.iou.toFixed(2),
    )
  }
  summary.push('| ' + cells.join(' | ') + ' |')
}
summary.push(
  '',
  '단일 문자는 800×356, 게임 캡처와 입력 도안은 1600×712에서 위치 보정 없이 비교했다. 단일 문자와 검증 문구의 RGB 최솟값 기준은 170, 전체 그림은 240이다. 측정 문구는 보정에도 사용했다. 별도 검증 문구는 거리 필드 계산에서 제외했다.',
  '',
  '## 별도 검증 문구',
  '',
  '| 입력 | 기준과 실측 | 게임과 실측 | 게임과 기준 |',
  '|---|---:|---:|---:|',
)
for (const r of results.filter((r) => r.group === 'holdout'))
  summary.push(
    '| `' +
      r.name +
      '` | ' +
      [r.reference, r.gameVsMeasured, r.gameVsReference].map((v) => percent(v?.iou)).join(' | ') +
      ' |',
  )
if (transforms.length) {
  const maxPivot = Math.max(...transforms.map((t) => t.pivotError)),
    maxAngle = Math.max(...transforms.map((t) => t.angleError))
  const same = transforms.filter((t) => t.sameFit).length
  const sweep = results.filter((r) => r.group === 'sweep' && r.reference)
  const worst = sweep.slice().sort((a, b) => a.reference!.iou - b.reference!.iou)[0]
  summary.push(
    '',
    '## 회전 중심과 배치',
    '',
    '단일 글자의 `<rotate>` 회전 중심 최대 차이 ' +
      maxPivot.toFixed(5) +
      ' 보드 단위, 회전각 최대 차이 ' +
      maxAngle.toFixed(5) +
      '°. 기울임과 가로 배율을 적용하고 레이어 전체를 회전한 경우 태그·좌표·변환값 일치 ' +
      same +
      '/' +
      transforms.length +
      '건.',
    '',
    '아래는 size 125에서 글자마다 같은 가중치를 준 평균이다. 무게중심은 화면에 실제로 칠해진 픽셀로 계산해 회전 중심과 다를 수 있다.',
    '',
    '| 각도 | 글자 수 | 평균 겹침 | 최저 겹침 | 평균 무게중심 차이 | 최대 차이 |',
    '|---:|---:|---:|---:|---:|---:|',
  )
  const direction = sweep.flatMap((r) =>
    r.reference?.axisError === undefined ? [] : [r.reference.axisError],
  )
  if (direction.length) {
    const avg = direction.reduce((a, b) => a + b, 0) / direction.length
    const max = Math.max(...direction)
    console.log('long-axis error', direction.length, 'mean', avg, 'max', max)
    summary.splice(
      summary.indexOf('## 회전 중심과 배치') + 2,
      0,
      '두 이미지 모두 장축 방향의 픽셀 분산이 단축의 4배 이상인 ' +
        direction.length +
        '건에서 보이는 획의 방향 차이는 평균 ' +
        avg.toFixed(3) +
        '°, 최대 ' +
        max.toFixed(3) +
        '°다. 원형처럼 방향을 구분하기 힘든 글자는 제외하고 180° 단위로 비교했다.',
      '',
    )
  }
  for (const deg of angles) {
    const rows = sweep.filter((r) => r.name.endsWith(' ' + deg)).map((r) => r.reference!)
    if (!rows.length) continue
    const mean = (key: 'iou' | 'offset') => rows.reduce((v, r) => v + r[key], 0) / rows.length
    summary.push(
      '| ' +
        [
          deg + '°',
          rows.length,
          percent(mean('iou')),
          percent(Math.min(...rows.map((r) => r.iou))),
          mean('offset').toFixed(3) + 'px',
          Math.max(...rows.map((r) => r.offset)).toFixed(3) + 'px',
        ].join(' | ') +
        ' |',
    )
  }
  console.log(
    'rotation max pivot',
    maxPivot,
    'angle',
    maxAngle,
    'identical fit',
    same,
    '/',
    transforms.length,
    'worst mask',
    worst?.name,
    percent(worst?.reference?.iou),
  )
}
if (compareModes) {
  summary.push(
    '',
    '## 문자별 비교',
    '',
    '이동 폭은 em 단위다. 전각은 1em에 맞추고 영문 U는 두 표본에서 이동 폭을 측정한 뒤 보정 모드에서 0.774em에 맞춘다. 보정 전후는 같은 태그를 사용한다. 마지막 열은 양쪽에서 목표 크기 215×178(─, 一, ー는 215×30)에 맞춰 태그를 따로 계산했다.',
    '',
    '| 문자 | 이동 폭 실측 | 보정 폭 | 기본 | 확대 | 반전 | 기울임 | 회전 | 외곽선 | MCP 배치 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  )
  for (const row of advances)
    summary.push(
      '| ' +
        [
          row.ch,
          row.measuredAdvance.toFixed(5),
          row.reference ?? '—',
          ...['base', 'scale', 'flip', 'italic', 'rotate', 'outline', 'fit'].map((group) =>
            percent(results.find((r) => r.group === group && r.name === row.ch)?.reference?.iou),
          ),
        ].join(' | ') +
        ' |',
    )
  for (const r of results.filter((r) => r.group === 'picture'))
    summary.push(
      '',
      r.name.replace(/[^\p{L}\p{N}._-]/gu, '_') +
        ' · ' +
        percent(r.reference?.iou) +
        ' · 채색 영역의 채널당 평균 색 차이 ' +
        r.colorError?.toFixed(2) +
        ' / 255',
    )
}
if (errors.length) summary.push('', '오류 ' + errors.length + '건 · ' + report + '.json을 확인하세요.')
writeFileSync(resolve(dir, report + '.md'), summary.join('\n') + '\n')
if (!compareModes) console.log('게임 캡처와 실측 결과를 비교했습니다.')
for (const e of errors) console.error(e)
if (errors.length) process.exitCode = 1
writeFileSync(
  resolve(dir, report + '.json'),
  JSON.stringify(
    { version: atlas.version, compareModes, measuredMode, errors, advances, results, transforms },
    null,
    2,
  ),
)
