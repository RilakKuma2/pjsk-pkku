import { measuredCharacters } from './fontData'
import { pasteLayer } from './guide/paste'
import {
  create,
  shape,
  colors,
  fonts,
  resource,
  kinds,
  MAX,
  DEFAULT_BUDGET,
  MIN,
  W,
  H,
  unpack,
  type Layer,
} from './model'

// A compact, screen-space interface for multimodal models. No quaternions
// or resource URLs are required and only known catalog IDs can be selected.
export function instruction(budget = DEFAULT_BUDGET) {
  return `첨부 그림을 일본판 1번 폰트의 붙여넣기 전용 도안으로 만드세요. {"lines":["<pos=64><#564574><size=68>●"]} 형식의 JSON만 반환하세요.
실제 한계는 ${MAX}장, 기본 목표는 ${DEFAULT_BUDGET}장입니다. 이번에는 ${budget}장 이내로 아래 레이어부터 나열하세요. 한 줄은 새 文字에 한 번 붙이는 원문입니다.
실측 문자만 사용하세요. 사용 가능한 문자 목록은 ${measuredCharacters() || '● 단색 mark만 가능'}입니다.
각 줄은 태그 포함 UTF-16 60단위 이내, 보이는 글자 한 개입니다. 크기 24, 왼쪽 정렬, 위치·회전·배율·색·외곽선은 게임 기본값 그대로입니다. 도형이나 수동 이동, 폰트 변경을 요구하지 마세요.
${W}×${H}에서 한 줄의 위치는 <pos>와 <voffset>, 채움색은 <#rrggbb>, 크기는 <size>, 기울임은 <i angle=-35>로 넣으세요. <scale>과 <rotate>는 한 줄에 하나만 씁니다. <mark=#rrggbb>와 ●로 면을 가릴 수 있습니다.
인물은 머리카락 테두리와 눈을 최우선으로 맞추고 장수가 부족하면 옷 무늬와 장식을 먼저 줄이세요.`
}
export function parsePlan(raw: string): Layer[] {
  const data = JSON.parse(
    raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, ''),
  )
  if (Array.isArray(data?.lines)) {
    if (!data.lines.length || data.lines.length > MAX) throw Error('붙여넣기 원문은 1~150줄까지 가능합니다.')
    return data.lines.map((text: unknown, i: number) => pasteLayer(text, i + 1))
  }
  if (!Array.isArray(data?.layers)) return unpack(data)
  if (!data.layers.length || data.layers.length > MAX) throw Error('레이어는 1~150개까지 가능합니다.')
  return data.layers.map((item: Record<string, unknown>, i: number) => {
    const fail = (k: string): never => {
      throw Error(i + 1 + '번 레이어의 ' + k + ' 값을 확인하세요.')
    }
    if (!item || typeof item !== 'object') return fail('요소')
    const num = (k: string, min: number, max: number, fallback?: number) => {
      const n = item[k] ?? fallback
      return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? n : fail(k)
    }
    const int = (k: string, max: number, fallback?: number) => {
      const n = num(k, 1, max, fallback)
      return Number.isInteger(n) ? n : fail(k)
    }
    const x = num('x', -2 * W, 3 * W),
      y = num('y', -2 * H, 3 * H),
      deg = num('deg', -360, 360, 0)
    const kind = kinds.find((k) => k === item.kind)
    if (!kind) return fail('kind')
    const colorId = int('colorId', colors.length, 1),
      outlineSize = num('outlineSize', 0, 1, 0),
      outlineColorId = int('outlineColorId', colors.length, 2)
    if (kind === 'texts') {
      if (typeof item.text !== 'string' || !item.text.length || item.text.length > 60) return fail('text')
      return {
        ...create(kind, 1, x, y, 1, deg),
        text: item.text,
        fontId: int('fontId', fonts.length, 1),
        size: num('size', 24, 96, 48),
        lineSpacing: num('lineSpacing', -100, 100, 0),
        type: 514,
        colorId,
        outlineSize,
        outlineColorId,
      }
    }
    const id = int('id', 1e9)
    if (!resource(kind, id)) return fail('id')
    return {
      ...shape(id, x, y, num('w', MIN, 12000), num('h', MIN, 12000), colorId, num('alpha', 0, 1, 1), deg),
      outlineSize,
      outlineColorId,
      outlineAlpha: num('outlineAlpha', 0, 1, 1),
    }
  })
}
