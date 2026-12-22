import { createCanvas } from '@napi-rs/canvas'
import { H, W, type Layer } from '../src/model'
import { render } from '../src/renderer'

// Save only painted pixels, so the reader can composite any prefix without the fonts or the editor.
const canvas = createCanvas(W, H)
const ctx = canvas.getContext('2d')
export function sprite(layer: Layer) {
  const result = render(canvas as unknown as HTMLCanvasElement, [layer], {}, true)
  if (result.missing.length || result.loading) {
    // The renderer numbers its one-layer input from 1. The reader shows the card's actual index.
    throw Error(result.missing.map((s) => s.replace(/^(?:레이어 1 |#1 )/, '')).join(', ') || '소재 로드 중')
  }
  const rgba = ctx.getImageData(0, 0, W, H).data
  let left = W,
    top = H,
    right = -1,
    bottom = -1
  for (let y = 0; y < H; y++)
    for (let x = 0, p = y * W * 4 + 3; x < W; x++, p += 4) {
      if (!rgba[p]) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = y
    }
  if (right < 0) return null
  const patch = createCanvas(right - left + 1, bottom - top + 1)
  patch.getContext('2d').drawImage(canvas, -left, -top)
  return { left, top, url: patch.toDataURL('image/png') }
}
