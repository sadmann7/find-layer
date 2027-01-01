// The keys each test page scenario takes, shared by the X server and Safari harnesses.
// Keys use xkeys.py's names; Ctrl stands for Cmd on a Mac.
export type Step = [string[], number]

export function scenarios(N: number) {
  const Q = {
    cellstart:
      "inv-" +
      String(Math.floor(N * 0.6101))
        .padStart(7, "0")
        .slice(0, 6),
    order: "mango" + "trio",
    drawn: "kiwi" + "fruit",
    deep: "zebra" + "crossing",
    edges: "papaya" + "edge",
    many: "ty" + "rell",
  }
  const open = (q: string, wait = 2500): Step => [
    ["key:ctrl+f", "sleep:400", "type:" + q],
    wait,
  ]
  const stepWait = N >= 1000000 ? 5000 : 1500
  const next = (wait = stepWait): Step => [["key:Return"], wait]
  const prev = (wait = stepWait): Step => [["key:shift+Return"], wait]
  const firstWait = N >= 1000000 ? 15000 : 3500

  const scripts: Record<string, Step[]> = {
    order: [open(Q.order, firstWait), next(), next(), next(), prev(), prev()],
    drawn: [open(Q.drawn, firstWait), next(), next()],
    edges: [open(Q.edges, firstWait), next(), prev()],
    mutate: [open(Q.order, firstWait + 2500), next(3500), next(), next()],
    scrollaway: [open(Q.order, firstWait + 2500), next(), next()],
    filter: [open(Q.order, firstWait), next(3500), next(), next()],
    hide: [open(Q.order, firstWait), next(3500), next(), next()],
    cellstart: [open(Q.cellstart, firstWait), next(), next(), prev()],
    many: [open(Q.many, firstWait + 1500), next(), next(), prev(), prev()],
    handoff: [open(Q.order, firstWait), next(), next()],
    deep: [],
  }
  return { Q, scripts }
}
