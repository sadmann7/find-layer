// boxes.mjs <dir>: counts find outlines above and below the scroller in each capture, from steps.log's geometry.
import fs from "node:fs"
import path from "node:path"
import { PNG } from "pngjs"
const dir = process.argv[2]
for (const line of fs.readFileSync(path.join(dir, "steps.log"), "utf8").split("\n")) {
  if (!line.startsWith('{"name"')) continue
  const s = JSON.parse(line), many = /^(steps|far)-/.test(s.name)
  const img = PNG.sync.read(fs.readFileSync(path.join(dir, `${s.name}${many ? "-" + s.i : ""}.png`)))
  const [sx, sy, bar, w, h] = s.view, [gx, gy, gw, gh] = s.grid, k = img.width / Math.round(img.width / s.view[5]) || 1
  const X = (x) => Math.round((sx + x) * k), Y = (y) => Math.round((sy + bar + y) * k)
  const count = (y0, y1) => {
    const x0 = X(gx) + 2, x1 = Math.min(X(gx + gw), img.width) - 2, a = Y(y0), b = Math.min(Y(y1), img.height)
    if (b - a < 4) return 0
    const W = x1 - x0, H = b - a, at = (x, y) => { const i = ((y + a) * img.width + x + x0) << 2; return (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3 }
    const hist = new Map(); for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const v = Math.round(at(x, y)); hist.set(v, (hist.get(v) ?? 0) + 1) }
    const bg = [...hist].sort((p, q) => q[1] - p[1])[0][0], seen = new Uint8Array(W * H); let n = 0
    for (let i = 0; i < W * H; i++) {
      if (seen[i] || Math.abs(at(i % W, (i / W) | 0) - bg) < 25) continue
      const st = [i]; seen[i] = 1; let l = W, r = 0, t = H, d = 0
      while (st.length) { const j = st.pop(), x = j % W, y = (j / W) | 0; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); d = Math.max(d, y)
        for (const [p, q] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (p >= 0 && q >= 0 && p < W && q < H) { const m = q * W + p; if (!seen[m] && Math.abs(at(p, q) - bg) >= 25) { seen[m] = 1; st.push(m) } } }
      if (r - l > 25 * k && d - t > 8 * k) n++
    }
    return n
  }
  console.log([s.name.padEnd(24), "i" + s.i, "count", s.count, "row", s.row, "| drawn above/below", count(40, gy - 3), count(gy + gh + 3, h - 2), "| shown text above/inside/below/off", s.above, s.inside, s.below, s.offscreen, "| scroll", Math.round(s.scroll)].join(" "))
}
