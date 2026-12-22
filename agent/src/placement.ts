import { type Layer, fonts, labels, title, color, angle } from './model'
import { fontNote } from './fontData'

export function gameFont(l: Layer) {
  if (l.kind !== 'texts') return ''
  const f = fonts.find((f) => f.id === l.fontId)
  return [
    '글꼴 ' + l.fontId + ' · ' + (f?.name ?? '?') + ' · 크기 ' + l.size,
    fontNote(l.fontId ?? 1, l.text ?? ''),
  ]
    .filter(Boolean)
    .join(' · ')
}

function letteringSettings(l: Layer) {
  const ink = Array.from(
    new Set(Array.from(l.text?.matchAll(/<(?:color=)?["']?(#[a-f0-9]{3,8})["']?>/gi) ?? [], (m) => m[1])),
  )
  const alignment = l.type === 513 ? '왼쪽' : l.type === 516 ? '오른쪽' : '가운데'
  return [
    gameFont(l) + ' · ' + alignment + ' 정렬 · 줄 간격 ' + Math.round(l.lineSpacing ?? 0) + '%',
    '기본색 ' + l.colorId + '번 ' + color(l.colorId) + (ink.length ? ' · 태그색 ' + ink.join(', ') : ''),
    '외곽선 ' +
      Math.round((l.outlineSize ?? 0) * 100) +
      '% · ' +
      (l.outlineColorId ?? 1) +
      '번 ' +
      color(l.outlineColorId),
  ]
}
export function placementSettings(v: Layer) {
  if (v.kind === 'texts') return letteringSettings(v)
  const attrs = Object.entries(v)
    .filter(([k]) => k !== 'objectData' && k !== 'kind')
    .map(([k, u]) => k + '=' + u)
    .join('  ')
  return [attrs, v.colorId ? '색 ' + color(v.colorId) : ''].filter(Boolean)
}
export function placementGuide(layers: Layer[]) {
  return [
    '화면 중앙이 원점 · 위쪽이 +Y · 아래 레이어부터 배치',
    layers
      .map((v, i) => {
        const t = v.objectData
        return [
          i +
            1 +
            '. ' +
            labels[v.kind] +
            ' · ' +
            (v.kind === 'texts' ? title(v).replace(/<[^>]*>/g, '') : title(v)),
          'X ' +
            t.position.x.toFixed(2) +
            '  Y ' +
            t.position.y.toFixed(2) +
            '  × ' +
            t.scale.x.toFixed(4) +
            ' / ' +
            t.scale.y.toFixed(4) +
            '  ' +
            angle(t).toFixed(2) +
            '°',
          ...placementSettings(v),
          ...(v.kind === 'texts' ? ['입력할 문자열', v.text] : []),
          t.lock ? '잠금' : '',
          t.visible ? '' : '숨김',
        ]
          .filter(Boolean)
          .join('\n')
      })
      .join('\n\n'),
  ].join('\n\n')
}
