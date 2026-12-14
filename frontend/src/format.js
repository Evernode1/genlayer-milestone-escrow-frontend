export const STAGES = ["draft", "funded", "submitted", "judged", "settled"];
export const LABEL = {
  draft: "Draft", funded: "Funded", submitted: "Submitted", judged: "Judged",
  appealed: "Appealed", final_judged: "Final verdict", settled: "Settled", cancelled: "Cancelled",
  open: "Open", active: "Active", completed: "Completed",
};
export const AGREEMENT_FILTERS = ["", "open", "active", "completed", "cancelled"];
export const when = (s) => (Number(s) ? new Date(Number(s) * 1000).toLocaleString() : "-");
export const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(a || "");
export const tierOf = (score) =>
  score < 0 ? "" : score <= 39 ? "rejected" : score <= 69 ? "partial" : score <= 89 ? "accepted" : "excellent";
