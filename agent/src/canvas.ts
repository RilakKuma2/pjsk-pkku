// The browser uses DOM canvas. The stdio renderer supplies a Skia surface.
type Factory = (w: number, h: number) => HTMLCanvasElement
let create: Factory = (w, h) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
export function setCanvasFactory(factory: Factory) {
  create = factory
}
export function surface(w: number, h: number) {
  return create(w, h)
}
