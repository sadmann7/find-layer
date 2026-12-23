import fs from "node:fs"
for (const f of process.argv.slice(2)) for (const l of fs.readFileSync(f, "utf8").split("\n")) { if (l[0] !== "{") { if (l && !/fnm|Node.js path|documentation/.test(l)) console.log(l); continue } const o = JSON.parse(l)
  const bad = (o.steps ?? []).map((s, i) => s.ok === false || (s.bar && s.bar !== "ok") || (s.dl | s.dr) ? `${i}[want ${s.want} got ${s.got}${s.hl === false ? " NOHL" : ""}${s.onWord ? "" : " offword"}${s.inRoot === false ? " outside" : ""} dl${s.dl} dr${s.dr} bar ${s.bar}]` : 0).filter(Boolean)
  const g = o.steps?.filter((s) => s.gx !== undefined).map((s) => `${s.gx},${s.gy}`)
  console.log(`${o.pass ? "PASS" : "FAIL"} bars:${o.bars} ${o.browser} ${o.app}@${o.mode}${o.zoom ? "@z" + o.zoom : ""} ${o.name}${o.run > 1 ? " run" + o.run : ""} n${o.n} ${o.error ?? ""} ${bad.join(" ")} ${g?.length ? "gap " + g.join(" ") : ""} ${o.problems ? JSON.stringify(o.problems).slice(0, 260) : ""}`) }
