import { W, H, DEFAULT_BUDGET } from './limits'
import { surface } from './canvas'
import { palette, primitives } from './primitives'
import type { Target } from './optimizer'

export function target(
  source: CanvasImageSource,
  budget = DEFAULT_BUDGET,
  outline = 0.45,
  detail = true,
  seed = 42,
  fontId = 1,
): Target {
  function sample(width: number) {
    const height = Math.round((width * H) / W)
    const ctx = surface(width, height).getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, 0, 0, width, height)
    return ctx.getImageData(0, 0, width, height).data
  }
  const width = 288,
    edgeWidth = 576
  return {
    width,
    height: Math.round((width * H) / W),
    pixels: sample(width),
    scale: W / width,
    edgeWidth,
    edgeHeight: Math.round((edgeWidth * H) / W),
    edgePixels: sample(edgeWidth),
    primitives: primitives(detail, outline > 0, fontId),
    palette,
    budget,
    outline,
    seed,
  }
}
