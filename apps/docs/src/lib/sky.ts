export type Vector = [x: number, y: number, z: number]

export interface Sky {
  stars: Star[]
  figures: Figure[]
  lines: Vector[][]
  dust: Vector[][]
}

export interface Star {
  position: Vector
  magnitude: number
  color: number
  text: string
}

export interface Figure {
  path: number[]
  closing: [number, number][]
  middle: Vector
}

interface PackedPoints {
  ra: number[]
  dec: number[]
}

interface SkyFile {
  stars: PackedPoints & {
    magnitude: number[]
    color: number[]
    text: string[]
  }
  figures: Omit<Figure, "middle">[]
  lines: number[][]
  dust: PackedPoints[]
}

export const skyUrl = "/sky/stars.json"

export async function loadSky(signal: AbortSignal): Promise<Sky> {
  const response = await fetch(skyUrl, { signal })
  if (!response.ok) throw new Error(`${skyUrl}: ${response.status}`)
  const file: SkyFile = await response.json()
  const { magnitude, color, text } = file.stars
  const stars = unpack(file.stars, 100).map((position, i) => ({
    position,
    magnitude: magnitude[i] / 10,
    color: color[i],
    text: text[i],
  }))
  return {
    stars,
    figures: file.figures.map(({ path, closing }) => ({
      path,
      closing,
      middle: getMiddle(path.map((star) => stars[star].position)),
    })),
    lines: file.lines.map((line) =>
      line.flatMap((ra, i) =>
        i % 2 ? [] : [toVector(ra / 100, line[i + 1] / 100)],
      ),
    ),
    dust: file.dust.map((points) => unpack(points, 10)),
  }
}

export function toVector(ra: number, dec: number): Vector {
  const a = (ra * Math.PI) / 180
  const d = (dec * Math.PI) / 180
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]
}

export function dot(a: Vector, b: Vector) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

export function cross(a: Vector, b: Vector): Vector {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
}

export function combine(a: Vector, p: number, b: Vector, q: number): Vector {
  return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q]
}

export function normalize(a: Vector): Vector {
  const length = Math.hypot(...a)
  return [a[0] / length, a[1] / length, a[2] / length]
}

export function getAngle(a: Vector, b: Vector) {
  return Math.acos(Math.max(-1, Math.min(1, dot(a, b))))
}

export function slerp(a: Vector, b: Vector, t: number): Vector {
  const angle = getAngle(a, b)
  if (angle < 1e-5) return b
  return normalize(
    combine(a, Math.sin((1 - t) * angle), b, Math.sin(t * angle)),
  )
}

export function getMiddle(points: Vector[]) {
  return normalize(points.reduce((a, b) => combine(a, 1, b, 1)))
}

function unpack({ ra, dec }: PackedPoints, steps: number) {
  let sum = 0
  return ra.map((step, i) => {
    sum += step
    return toVector(sum / steps, dec[i] / steps)
  })
}
