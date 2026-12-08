import { countStats } from "./text.core.js";

self.addEventListener("message", e => {
  const m = e.data || {};
  if (m.cmd !== "count") return;
  let result = null;
  try { result = countStats(m.text || ""); } catch (err) { result = { error: String(err && err.message || err) }; }
  self.postMessage({ id: m.id, result });
});
