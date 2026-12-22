export type Sprite = { left: number; top: number; url: string }
export type Step = {
  title: string
  text?: string
  image: Sprite | null
  settings?: string[]
  outline?: { index: number; size: number }
  soft?: { index: number; image: Sprite }
}
export type Source = {
  name: string
  width: number
  height: number
  steps: Step[]
  sections: [number, string][]
  recommended: number[]
}
export type Work = {
  id: string
  name: string
  count: number
  preview: string
  gif?: string
  book: string
}
export type Collection = { colors: string[]; works: Work[] }
