import { fromWei } from "../genlayer.js";

const STEPS = [
  ["1 · Agree the rubric", "Client creates an agreement and adds milestones, each with a locked spec and a weighted rubric (weights sum to 100). It cannot be edited later."],
  ["2 · Fund the escrow", "The client funds a milestone with exactly its stated amount. The GEN sits in the contract, not with either party."],
  ["3 · Submit evidence", "The freelancer submits 1–5 public https evidence URLs — a PR, a deployed site, a report — plus a note."],
  ["4 · Validators judge", "Anyone calls judge. GenLayer validators fetch the evidence live and score every rubric criterion 0–100 under the Equivalence Principle."],
  ["5 · Appeal window", "Funds stay locked for 3 days. Either party can accept the verdict, or appeal once by posting a 5% bond for a fresh jury."],
  ["6 · Proportional payout", "Finalize pays the freelancer score% of the milestone and refunds the rest to the client. Both reputations update on-chain."],
];

export default function Home({ stats, go }) {
  return (
    <section>
      <div className="hero">
        <h1>Escrow that reads the work before it pays.</h1>
        <p className="sub">VerdictEscrow locks each milestone's spec and weighted rubric up front, then lets GenLayer validators fetch the freelancer's evidence and score it. Payment is proportional to the verdict — no trusted arbiter, no all-or-nothing.</p>
        <button onClick={() => go("create")}>Create an agreement</button>
        <button className="ghost" onClick={() => go("agreements")}>Browse agreements</button>
      </div>
      <h2>How it works</h2>
      <div className="steps">
        {STEPS.map(([t, d]) => <div key={t}><b>{t}</b><span>{d}</span></div>)}
      </div>
      <h2>Verdict tiers</h2>
      <p className="hint">The weighted score decides the payout split. Validators must agree on the tier, so consensus can never straddle a boundary.</p>
      {[["Rejected · 0–39", 39, "bad"], ["Partial · 40–69", 69, ""], ["Accepted · 70–89", 89, "ok"], ["Excellent · 90–100", 100, "ok"]].map(([t, w, c]) => (
        <div key={t}><span className="meta">{t} — freelancer is paid score% of the milestone</span><div className={"bar " + c}><i style={{ width: w + "%" }} /></div></div>
      ))}
      {stats && (
        <>
          <h2>Platform so far</h2>
          <dl className="stats">
            <div><dt>Agreements</dt><dd>{stats.agreements}</dd></div>
            <div><dt>Milestones</dt><dd>{stats.milestones}</dd></div>
            <div><dt>Settled</dt><dd>{stats.settled}</dd></div>
            <div><dt>Escrowed</dt><dd>{fromWei(stats.total_escrowed)} GEN</dd></div>
            <div><dt>Paid to freelancers</dt><dd>{fromWei(stats.total_paid)} GEN</dd></div>
            <div><dt>Refunded to clients</dt><dd>{fromWei(stats.total_refunded)} GEN</dd></div>
          </dl>
          <button className="ghost" onClick={() => go("stats")}>Full platform stats</button>
        </>
      )}
    </section>
  );
}
