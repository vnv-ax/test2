// Общее состояние двух листов: какой редактор сейчас «активный».
export const ctx = { main: null, plan: null, last: "main", planOpen: false };

export function activeEditor() {
  if (ctx.last === "plan" && ctx.plan && ctx.planOpen) return ctx.plan;
  return ctx.main;
}
export function activeName() { return activeEditor() === ctx.plan && ctx.plan ? "plan" : "main"; }
