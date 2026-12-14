import { useState } from "react";
import { errText, fromWei, read, short, toWei } from "../genlayer.js";

export default function Stats({ stats, cfg }) {
  const [amount, setAmount] = useState("10");
  const [score, setScore] = useState("85");
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState("");
  if (!stats) return <p className="empty">Loading platform stats…</p>;

  async function doPreview() {
    setErr(""); setPreview(null);
    try {
      const s = Number(score);
      if (!Number.isInteger(s) || s < 0 || s > 100) throw new Error("Score must be a whole number 0–100.");
      setPreview(await read("preview_payout", [toWei(amount), s]));
    } catch (e) { setErr(errText(e)); }
  }

  const escrowed = BigInt(stats.total_escrowed || 0);
  const pct = (v) => (escrowed > 0n ? Number((BigInt(v || 0) * 100n) / escrowed) : 0);

  return (
    <section>
      <h2>Platform stats</h2>
      <p className="hint">Owner {short(stats.owner)} · {stats.paused ? "paused" : "live"} · read live from <code>get_platform_stats</code> and <code>get_config</code>.</p>
      <dl className="stats">
        <div><dt>Agreements</dt><dd>{stats.agreements}</dd></div>
        <div><dt>Milestones</dt><dd>{stats.milestones}</dd></div>
        <div><dt>Settled</dt><dd>{stats.settled}</dd></div>
        <div><dt>Appeals</dt><dd>{stats.appeals}</dd></div>
        <div><dt>Total escrowed</dt><dd>{fromWei(stats.total_escrowed)} GEN</dd></div>
        <div><dt>Paid to freelancers</dt><dd>{fromWei(stats.total_paid)} GEN</dd></div>
        <div><dt>Refunded to clients</dt><dd>{fromWei(stats.total_refunded)} GEN</dd></div>
        <div><dt>Bonds forfeited</dt><dd>{fromWei(stats.total_bonds_forfeited)} GEN</dd></div>
      </dl>
      {[["Paid out of escrowed", stats.total_paid, "ok"], ["Refunded out of escrowed", stats.total_refunded, ""]].map(([t, v, c]) => (
        <div key={t}><span className="meta">{t}: {pct(v)}%</span><div className={"bar " + c}><i style={{ width: pct(v) + "%" }} /></div></div>
      ))}

      {cfg && (
        <section>
          <h3>Contract config</h3>
          <table><tbody>
            <tr><th>Appeal window</th><td>{Math.round(Number(cfg.appeal_window_seconds) / 86400)} days ({cfg.appeal_window_seconds}s)</td></tr>
            <tr><th>Appeal bond</th><td>{Number(cfg.appeal_bond_bps) / 100}% of the milestone (min 1 base unit)</td></tr>
            <tr><th>Appeal must move score</th><td>≥ {cfg.appeal_min_improvement} points in the appellant's favour, else the bond is forfeited</td></tr>
            <tr><th>Validator tolerance</th><td>weighted total ±{cfg.score_tolerance}, each criterion ±{cfg.criterion_tolerance}, same tier</td></tr>
            <tr><th>Limits</th><td>{cfg.max_criteria} criteria · {cfg.max_milestones_per_agreement} milestones/agreement · {cfg.max_evidence_urls} evidence URLs · max milestone {fromWei(cfg.max_milestone_amount)} GEN</td></tr>
            <tr><th>Tiers</th><td>{Object.entries(cfg.tiers || {}).map(([k, v]) => `${k} ${v}`).join(" · ")}</td></tr>
            <tr><th>Lifecycle</th><td>{(cfg.lifecycle || []).join(" → ")}</td></tr>
          </tbody></table>
        </section>
      )}

      <section>
        <h3>Payout preview</h3>
        <p className="hint">Deterministic maths from the contract's <code>preview_payout</code> — the UI never reimplements it.</p>
        <div className="row">
          <label>Milestone amount (GEN)<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></label>
          <label>Score 0–100<input value={score} onChange={(e) => setScore(e.target.value)} inputMode="numeric" /></label>
        </div>
        <input type="range" min="0" max="100" value={Number(score) || 0} onChange={(e) => setScore(e.target.value)} aria-label="Score" />
        <button onClick={doPreview}>Preview payout</button>
        {err && <p className="err">{err}</p>}
        {preview && (
          <dl className="stats">
            <div><dt>Tier</dt><dd>{preview.tier}</dd></div>
            <div><dt>Freelancer paid</dt><dd>{fromWei(preview.pay)} GEN</dd></div>
            <div><dt>Client refunded</dt><dd>{fromWei(preview.refund)} GEN</dd></div>
            <div><dt>Appeal bond</dt><dd>{fromWei(preview.appeal_bond)} GEN</dd></div>
          </dl>
        )}
      </section>
    </section>
  );
}
