import { fromWei, short, write } from "../genlayer.js";

export default function Admin({ stats, cfg, run, busy }) {
  if (!stats) return <p className="empty">Loading…</p>;
  return (
    <section>
      <h2>Admin</h2>
      <p className="hint">Owner {short(stats.owner)}. The owner's only power is pause — and pause never blocks finalize or cancel, so escrowed funds can never be trapped. The owner cannot move funds, edit a rubric, or override a verdict.</p>
      <p>Status: <span className={"tag " + (stats.paused ? "cancelled" : "settled")}>{stats.paused ? "Paused" : "Live"}</span></p>
      {stats.paused
        ? <button disabled={!!busy} onClick={() => run("Unpause", (c) => write(c, "unpause"))}>Unpause contract</button>
        : <button className="danger" disabled={!!busy} onClick={() => window.confirm("Pause the contract? New agreements, funding, evidence, judging and appeals stop; finalize and cancel still work.") && run("Pause", (c) => write(c, "pause"))}>Pause contract</button>}
      <dl className="stats">
        <div><dt>Agreements</dt><dd>{stats.agreements}</dd></div>
        <div><dt>Milestones</dt><dd>{stats.milestones}</dd></div>
        <div><dt>Settled</dt><dd>{stats.settled}</dd></div>
        <div><dt>Appeals</dt><dd>{stats.appeals}</dd></div>
        <div><dt>Total escrowed</dt><dd>{fromWei(stats.total_escrowed)} GEN</dd></div>
        <div><dt>Bonds forfeited</dt><dd>{fromWei(stats.total_bonds_forfeited)} GEN</dd></div>
      </dl>
      {cfg && <p className="hint">Appeal window {Math.round(Number(cfg.appeal_window_seconds) / 86400)} days · bond {Number(cfg.appeal_bond_bps) / 100}% · appeal must move the score ≥{cfg.appeal_min_improvement} points · max {cfg.max_criteria} criteria, {cfg.max_milestones_per_agreement} milestones per agreement, {cfg.max_evidence_urls} evidence URLs.</p>}
    </section>
  );
}
