const M = require("../js/model.js"), S = require("../js/smart.js"), L = require("../js/layout.js"), D = require("../js/docx.js");
const fs = require("fs");
(async () => {
  for (const kind of ["letter", "order", "statement"]) {
    const st = M.exampleState(kind);
    const lay = L.buildLayout(st);
    const buf = await D.exportDocx(lay, st, true);
    fs.writeFileSync(`/tmp/gost-${kind}.docx`, buf);
    console.log(kind, "items:", lay.items.length, "bytes:", buf.length);
  }
  // ghost mode не должен падать
  const st = M.defaultState();
  const g = L.buildLayout(st, { ghosts: true });
  console.log("ghost items:", g.items.map(i => i.type + (i.zone ? ":" + i.zone : "")).join(" "));
})().catch(e => { console.error(e); process.exit(1); });
