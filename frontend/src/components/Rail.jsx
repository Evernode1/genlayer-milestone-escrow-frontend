import { LABEL, STAGES } from "../format.js";

export default function Rail({ status }) {
  if (status === "cancelled") return <div className="rail cancelled">Cancelled — escrow refunded to the client</div>;
  const at = status === "appealed" || status === "final_judged" ? STAGES.indexOf("judged") : STAGES.indexOf(status);
  return (
    <ol className="rail" aria-label="Milestone progress">
      {STAGES.map((s, i) => (
        <li key={s} className={i < at ? "done" : i === at ? "now" : ""}>
          {s === "judged" && (status === "appealed" || status === "final_judged") ? LABEL[status] : LABEL[s]}
        </li>
      ))}
    </ol>
  );
}
