import { useState } from "react";
import { toWei, write } from "../genlayer.js";
import { isAddr, same } from "../format.js";

export default function Create({ me, agreements, run, busy, go }) {
  const [f, setF] = useState({ freelancer: "", title: "", description: "" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const badAgreement =
    !isAddr(f.freelancer.trim()) || same(f.freelancer.trim(), me) ||
    f.title.trim().length < 3 || f.title.trim().length > 120 ||
    f.description.trim().length < 10 || f.description.trim().length > 2000;

  const mine = (agreements || []).filter((a) => same(a.client, me) && ["open", "active"].includes(a.status));
  const [m, setM] = useState({ agreementId: "", title: "", spec: "", amount: "1" });
  const [crit, setCrit] = useState([
    { name: "Correctness", description: "The delivered work does what the spec says, including edge cases.", weight: "60" },
    { name: "Quality", description: "Code or deliverable quality: clarity, tests, and documentation.", weight: "40" },
  ]);
  const setMk = (k) => (e) => setM({ ...m, [k]: e.target.value });
  const setCritK = (i, k) => (e) => setCrit(crit.map((c, j) => (j === i ? { ...c, [k]: e.target.value } : c)));
  const weightSum = crit.reduce((s, c) => s + (Number(c.weight) || 0), 0);
  let amountWei = null;
  try { amountWei = toWei(m.amount); if (amountWei <= 0n) amountWei = null; } catch { amountWei = null; }
  const badMilestone =
    !/^\d+$/.test(m.agreementId.trim()) || Number(m.agreementId) < 1 ||
    m.title.trim().length < 3 || m.title.trim().length > 120 ||
    m.spec.trim().length < 20 || m.spec.trim().length > 4000 ||
    !amountWei || crit.length < 1 || crit.length > 8 || weightSum !== 100 ||
    crit.some((c) => !c.name.trim() || c.name.trim().length > 80 || !c.description.trim() || c.description.trim().length > 500 || !Number.isInteger(Number(c.weight)) || Number(c.weight) < 1) ||
    new Set(crit.map((c) => c.name.trim().toLowerCase())).size !== crit.length;

  return (
    <section>
      <form onSubmit={(e) => { e.preventDefault(); run("Create agreement", (c) => write(c, "create_agreement", [f.freelancer.trim(), f.title.trim(), f.description.trim()])); }}>
        <h2>Create an agreement</h2>
        <p className="hint">You are the client. The freelancer must be a different wallet. No funds move yet — funding happens per milestone.</p>
        <label>Freelancer wallet<input value={f.freelancer} onChange={set("freelancer")} placeholder="0x..." /></label>
        {f.freelancer && !isAddr(f.freelancer.trim()) && <p className="err">Enter a valid 0x address (42 characters).</p>}
        {same(f.freelancer.trim(), me) && <p className="err">Client and freelancer must differ.</p>}
        <label>Title (3–120 characters)<input value={f.title} onChange={set("title")} maxLength={120} placeholder="Build the payments API" /></label>
        <label>Description (10–2000 characters)<textarea rows={4} value={f.description} onChange={set("description")} maxLength={2000} /></label>
        <button disabled={badAgreement || !!busy}>Create agreement</button>
        {!me && <p className="hint">Connect your wallet first — the connected wallet becomes the client.</p>}
      </form>

      <form onSubmit={(e) => {
        e.preventDefault();
        const rubric = crit.map((c) => ({ name: c.name.trim(), description: c.description.trim(), weight: Number(c.weight) }));
        run("Add milestone", (c) => write(c, "add_milestone", [Number(m.agreementId), m.title.trim(), m.spec.trim(), amountWei, JSON.stringify(rubric)]));
      }}>
        <h2>Add a milestone</h2>
        <p className="hint">Client only, on an open or active agreement. The spec and rubric lock immutably — there is no edit method — so write them to be judged from evidence URLs alone.</p>
        {mine.length > 0 && (
          <label>Your agreements
            <select value={m.agreementId} onChange={setMk("agreementId")}>
              <option value="">Choose one…</option>
              {mine.map((a) => <option key={a.id} value={a.id}>#{a.id} — {a.title}</option>)}
            </select>
          </label>
        )}
        <label>Agreement ID<input value={m.agreementId} onChange={setMk("agreementId")} inputMode="numeric" placeholder="1" /></label>
        <label>Milestone title (3–120 characters)<input value={m.title} onChange={setMk("title")} maxLength={120} placeholder="Pagination + error handling" /></label>
        <label>Spec (20–4000 characters, be specific and testable)<textarea rows={5} value={m.spec} onChange={setMk("spec")} maxLength={4000} /></label>
        <label>Amount in GEN<input value={m.amount} onChange={setMk("amount")} inputMode="decimal" /></label>
        {m.amount && !amountWei && <p className="err">Enter a GEN amount above zero, up to 18 decimals.</p>}
        <h3>Rubric — weights must sum to exactly 100</h3>
        {crit.map((c, i) => (
          <div className="crit" key={i}>
            <label>Criterion name<input value={c.name} onChange={setCritK(i, "name")} maxLength={80} /></label>
            <label>What good looks like<input value={c.description} onChange={setCritK(i, "description")} maxLength={500} /></label>
            <label>Weight<input value={c.weight} onChange={setCritK(i, "weight")} inputMode="numeric" /></label>
            <button type="button" className="ghost" disabled={crit.length <= 1} onClick={() => setCrit(crit.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <p className={weightSum === 100 ? "ok" : "err"}>Weights sum to {weightSum} / 100{weightSum !== 100 ? " — adjust until they total exactly 100." : ""}</p>
        <button type="button" className="ghost" disabled={crit.length >= 8} onClick={() => setCrit([...crit, { name: "", description: "", weight: "0" }])}>Add criterion (max 8)</button>
        <br />
        <button disabled={badMilestone || !!busy}>Add milestone</button>
        <button type="button" className="ghost" onClick={() => go("agreements")}>Fund it from Agreements →</button>
      </form>
    </section>
  );
}
