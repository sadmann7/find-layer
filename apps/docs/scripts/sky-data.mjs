// Makes public/sky/stars.json from the data folder of d3-celestial:
//   node scripts/sky-data.mjs <d3-celestial>/data
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const DUST = 26_000

const figures = [
  {
    name: "Big Dipper",
    path: ["Alkaid", "Mizar", "Alioth", "Megrez", "Phecda", "Merak", "Dubhe"],
    closing: [["Dubhe", "Megrez"]],
  },
  {
    name: "Orion",
    path: [
      "Betelgeuse",
      "Bellatrix",
      "Mintaka",
      "Alnilam",
      "Alnitak",
      "Saiph",
      "Rigel",
    ],
    closing: [
      ["Rigel", "Mintaka"],
      ["Alnitak", "Betelgeuse"],
    ],
  },
]

const pleiades = [
  "Alcyone",
  "Atlas",
  "Electra",
  "Maia",
  "Merope",
  "Taygeta",
  "Pleione",
  "Celaeno",
  "Asterope",
]

const commonNames = [
  { name: "North Star", stars: ["Polaris"] },
  { name: "Pleiades", stars: pleiades },
  { name: "Seven Sisters", stars: pleiades },
  { name: "Scorpio", stars: ["Antares"] },
  { name: "Dog Star", stars: ["Sirius"] },
  {
    name: "Little Dipper",
    stars: [
      "Polaris",
      "Yildun",
      "Circitores",
      "Akfa Farkadain",
      "Anwa Farkadain",
      "Pherkad",
      "Kochab",
    ],
  },
  { name: "Orion’s Belt", stars: ["Alnitak", "Alnilam", "Mintaka"] },
  { name: "Summer Triangle", stars: ["Vega", "Deneb", "Altair"] },
  {
    name: "Southern Cross",
    stars: ["Acrux", "Mimosa", "Gacrux", "Imai", "Ginan"],
  },
]

const read = (file) =>
  JSON.parse(readFileSync(path.join(process.argv[2], file), "utf8"))

const names = read("starnames.json")
const constellations = new Map(
  read("constellations.json").features.map(({ id, properties }) => [
    id,
    properties.name,
  ]),
)
const stars = read("stars.6.json")
  .features.map(({ id, properties, geometry }) => {
    const { name, desig, c } = names[id] ?? {}
    const [ra, dec] = geometry.coordinates
    const { mag, bv } = properties
    return {
      id,
      name,
      desig,
      constellation: constellations.get(c),
      ra,
      dec,
      mag,
      bv: Number(bv || 0.6),
    }
  })
  .toSorted((a, b) => a.mag - b.mag)
const indexOf = (name) => stars.findIndex((star) => star.name === name)

function getText({ id, name, desig, constellation }) {
  const figure = figures.find(({ path }) => path.includes(name))
  const place = figure?.name ?? constellation
  if (name) {
    const common = commonNames
      .filter(({ stars }) => stars.includes(name))
      .map(({ name }) => name)
    // Orion’s Belt already has Orion in it, and Find would count both.
    const hasPlace = common.some((other) => other.includes(place))
    // A fourth name wouldn’t fit on a phone.
    return [name, ...common, !hasPlace && place]
      .filter(Boolean)
      .slice(0, 3)
      .join("  ")
  }
  if (desig) return place ? `${desig} ${place}` : desig
  return `HIP ${id}`
}

// Each outline's edges by the degree of declination they cross.
const milkyWay = read("mw.json").features.map(({ geometry }) => {
  const { type, coordinates } = geometry
  const rings = (type === "MultiPolygon" ? coordinates : [coordinates]).flat()
  const bands = Array.from({ length: 181 }, () => [])
  for (const ring of rings)
    for (const [i, [ax, ay]] of ring.entries()) {
      const [bx, by] = ring.at(i - 1)
      const top = Math.floor(Math.max(ay, by)) + 90
      for (let band = Math.floor(Math.min(ay, by)) + 90; band <= top; band++)
        bands[band].push([ax, ay, bx, by])
    }
  return bands
})

function isInside(bands, x, y) {
  const crossed = bands[Math.floor(y) + 90].filter(
    ([ax, ay, bx, by]) =>
      ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax,
  )
  return crossed.length % 2 === 1
}

let seed = 7
function random() {
  seed = (seed * 48_271) % 2_147_483_647
  return seed / 2_147_483_647
}

const dust = milkyWay.map(() => [])
for (let count = 0; count < DUST;) {
  const ra = random() * 360 - 180
  const dec = (Math.asin(random() * 2 - 1) * 180) / Math.PI
  const level = milkyWay.findLastIndex((bands) => isInside(bands, ra, dec))
  if (random() >= ((level + 1) / milkyWay.length) ** 1.6) continue
  dust[level].push([ra, dec])
  count++
}

// Positions are whole steps, and each right ascension counts from the one before it.
function pack(points, steps) {
  const ras = points.map(([ra]) => Math.round(ra * steps))
  return {
    ra: ras.map((ra, i) => ra - (ras[i - 1] ?? 0)),
    dec: points.map(([, dec]) => Math.round(dec * steps)),
  }
}

const data = {
  license: readFileSync(
    path.join(import.meta.dirname, "../public/sky/LICENSE.txt"),
    "utf8",
  ),
  stars: {
    ...pack(
      stars.map(({ ra, dec }) => [ra, dec]),
      100,
    ),
    magnitude: stars.map(({ mag }) => Math.round(mag * 10)),
    color: stars.map(
      ({ bv }) => [0, 0.3, 0.6, 1, 1.4].filter((limit) => bv >= limit).length,
    ),
    text: stars.map(getText),
  },
  figures: figures.map(({ path, closing }) => ({
    path: path.map(indexOf),
    closing: closing.map((pair) => pair.map(indexOf)),
  })),
  lines: read("constellations.lines.json").features.flatMap(({ geometry }) =>
    geometry.coordinates.map((line) =>
      line.flat().map((degrees) => Math.round(degrees * 100)),
    ),
  ),
  dust: dust.map((points) =>
    pack(
      points.toSorted(([a], [b]) => a - b),
      10,
    ),
  ),
}
writeFileSync(
  path.join(import.meta.dirname, "../public/sky/stars.json"),
  JSON.stringify(data) + "\n",
)
