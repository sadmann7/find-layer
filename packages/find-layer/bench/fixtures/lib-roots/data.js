// site/data.ts
var CUSTOMERS = [
  "Acme",
  "Globex",
  "Initech",
  "Umbrella",
  "Hooli",
  "Stark",
  "Wayne",
  "Tyrell"
];
var WORDS = "alpha bravo cargo delta engine filter gamma harbor index jungle kernel ledger matrix nebula orbit packet quartz render signal tensor update vector widget yonder zenith invoice shipment customer order status pending refund warehouse".split(
  " "
);
function plantedTokens(n, fragmentOffset = 37) {
  const at = (f) => Math.min(n - 1, Math.floor(n * f));
  return [
    { token: "kiwifruit", rows: [5, at(0.5)] },
    {
      token: "zebracrossing",
      rows: [Math.min(n - 1, at(0.874) + fragmentOffset)]
    },
    { token: "mangotrio", rows: [at(0.305), at(0.61), at(0.915)] },
    { token: "papayaedge", rows: [0, n - 1] }
  ];
}
function makeRows(n, fragmentOffset) {
  let seed = 7;
  const rnd = () => (seed = seed * 1103515245 + 12345 & 2147483647) / 2147483647;
  const extra = /* @__PURE__ */ new Map();
  for (const { token, rows: rows2 } of plantedTokens(n, fragmentOffset))
    for (const r of rows2)
      extra.set(r, (extra.get(r) ? extra.get(r) + " " : "") + token);
  const rows = [];
  for (let i = 0; i < n; i++) {
    let note = "";
    for (let w = 0; w < 6; w++) note += WORDS[rnd() * WORDS.length | 0] + " ";
    if (extra.has(i)) note += extra.get(i);
    rows[i] = {
      id: "INV-" + String(i + 1).padStart(7, "0"),
      customer: CUSTOMERS[i % CUSTOMERS.length],
      note: note.trim()
    };
  }
  return rows;
}

// bench/fixtures/data.ts
function makeRows2(count) {
  return makeRows(count, 0);
}
export {
  makeRows2 as makeRows
};
