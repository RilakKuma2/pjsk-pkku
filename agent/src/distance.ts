// Squared Euclidean distance transform. Each row/column is the lower
// envelope of the distance parabolas seeded by antialiased edge samples.
export function distances(a: Float32Array, w: number, h: number) {
  const length = Math.max(w, h)
  const v = new Int32Array(length),
    z = new Float64Array(length + 1),
    f = new Float32Array(length)
  function scan(start: number, stride: number, n: number) {
    for (let q = 0; q < n; q++) f[q] = a[start + stride * q]
    let k = 0
    v[0] = 0
    z[0] = -Infinity
    z[1] = Infinity
    for (let q = 1; q < n; q++) {
      let s = 0
      for (;;) {
        const i = v[k]
        s = (f[q] + q * q - f[i] - i * i) / (2 * (q - i))
        if (s > z[k]) break
        k--
      }
      v[++k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++
      a[start + q * stride] = (q - v[k]) ** 2 + f[v[k]]
    }
  }
  for (let y = 0; y < h; y++) scan(y * w, 1, w)
  for (let x = 0; x < w; x++) scan(x, w, h)
}
