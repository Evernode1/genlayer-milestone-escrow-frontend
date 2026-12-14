import { useState } from "react";
import { appealBond, fromWei, short, write } from "../genlayer.js";
import { LABEL, same, when } from "../format.js";
import Rail from "./Rail.jsx";

function Milestone({ a, m, me, run, busy }) {
  const [urls, setUrls] = useState((m.evidence_urls || []).join("\n"));
  const [note, setNote] = useState(m.evidence_note || "");
  const [reason, setReason] = useState("");
  const isClient = same(me, a.client), isFreelancer = same(me, a.freelancer), isParty = isClient || isFreelancer;
  const id = Number(m.id);
  const bond = appealBond(m.amount);
  const deadlinePassed = Number(m.appeal_deadline) > 0 && Date.now() / 1000 > Number(m.appeal_deadline);
  const bothAccepted = m.client_accepted && m.freelancer_accepted;
  const myAccepted = isClient ? m.client_accepted : m.freelancer_accepted;
  const urlList = urls.split("\n").map((u) => u.trim()).filter(Boolean);
  const urlsOk = urlList.length >= 1 && urlList.length <= 5 && new Set(urlList).size === urlList.length &&
    urlList.every((u) => /^https:\/\/[^\s"'<>`]+$/.test(u) && u.length <= 500);
  const finalizeReady = m.status === "final_judged" || (m.status === "judged" && (bothAccepted || deadlinePassed));

  return (
    <section>
      <h3>#{m.id} {m.title} <span className={"tag " + m.status}>{LABEL[m.status] || m.status}</span></h3>
      <p className="meta">{fromWei(m.amount)} GEN · created {when(m.created_at)}</p>
      <Rail status={m.status} />
      <p className="req">{m.spec}</p>

      <table>
        <thead><tr><th>Rubric criterion</th><th>What good looks like</th><th>Weight</th><th>Score</th></tr></thead>
        <tbody>
          {(m.rubric || []).map((r, i) => (
            <tr key={i}><td>{r.name}</td><td>{r.description}</td><td>{r.weight}</td><td>{(m.scores || [])[i] ?? "—"}</td></tr>
          ))}
        </tbody>
      </table>

      {(m.evidence_urls || []).length > 0 && (
        <div className="subbox">
          <h3>Evidence</h3>
          {m.evidence_urls.map((u) => <p key={u}><a href={u} target="_blank" rel="noreferrer">{u}</a></p>)}
          {m.evidence_note && <p className="req">{m.evidence_note}</p>}
        </div>
      )}

      {Number(m.score) >= 0 && (
        <div className="subbox">
          <p><span className="score">{m.score}</span> / 100 <span className={"tag " + m.tier}>{m.tier}</span></p>
          {m.reason && <p className="req">{m.reason}</p>}
          <p className="meta">
            Client accepted: {m.client_accepted ? "yes" : "no"} · Freelancer accepted: {m.freelancer_accepted ? "yes" : "no"}
            {m.status === "judged" && <> · appeal deadline {when(m.appeal_deadline)}{deadlinePassed ? " (passed)" : ""}</>}
          </p>
          {m.appealed && <p className="meta">Appealed by {short(m.appellant)} — “{m.appeal_reason}”</p>}
        </div>
      )}
      {m.status === "settled" && <p className="ok">Settled: freelancer paid {fromWei(m.paid)} GEN, client refunded {fromWei(m.refunded)} GEN.</p>}
      {m.status === "cancelled" && <p className="err">Cancelled{m.refunded && m.refunded !== "0" ? ` — ${fromWei(m.refunded)} GEN refunded to the client` : ""}.</p>}

      {!me && ["draft", "funded", "submitted", "judged", "appealed"].includes(m.status) &&
        <p className="hint">Connect your wallet to act on this milestone. Judging and finalizing are open to anyone; funding, evidence, accepting and appealing are party-only.</p>}

      {m.status === "draft" && (
        <div className="subbox">
          <h3>Fund this milestone</h3>
          <p className="hint">Client only, exactly {fromWei(m.amount)} GEN. The spec and rubric above are already locked.</p>
          <button disabled={!!busy || !isClient} onClick={() => run("Fund milestone #" + id, (c) => write(c, "fund_milestone", [id], BigInt(m.amount)))}>
            Fund {fromWei(m.amount)} GEN
          </button>
          {me && !isClient && <span className="hint">Connect as the client ({short(a.client)}) to fund.</span>}
        </div>
      )}

      {(m.status === "funded" || m.status === "submitted") && (
        <form onSubmit={(e) => { e.preventDefault(); run("Submit evidence #" + id, (c) => write(c, "submit_evidence", [id, JSON.stringify(urlList), note.trim()])); }}>
          <h3>{m.status === "submitted" ? "Update evidence" : "Submit evidence"}</h3>
          <p className="hint">Freelancer only. 1–5 unique public https URLs, one per line — validators fetch them live when judging. You can update until judgement.</p>
          <label>Evidence URLs<textarea rows={3} value={urls} onChange={(e) => setUrls(e.target.value)} placeholder={"https://github.com/owner/repo/pull/12\nhttps://your-deployed-site.example"} /></label>
          {urls.trim() && !urlsOk && <p className="err">Use 1–5 unique https:// URLs, one per line.</p>}
          <label>Note for the jury (optional, max 1000 characters)<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></label>
          <button disabled={!!busy || !isFreelancer || !urlsOk}>Submit evidence</button>
          {me && !isFreelancer && <span className="hint">Connect as the freelancer ({short(a.freelancer)}) to submit.</span>}
        </form>
      )}

      {m.status === "submitted" && (
        <div className="subbox">
          <h3>Run the jury</h3>
          <p className="hint">Anyone can call this. Validators fetch every evidence URL and score the rubric; funds stay escrowed for the appeal window.</p>
          <button disabled={!!busy || !me} onClick={() => run("Judge milestone #" + id, (c) => write(c, "judge", [id]))}>Judge now</button>
        </div>
      )}

      {m.status === "judged" && (
        <div className="subbox">
          <h3>Verdict: accept or appeal</h3>
          <p className="hint">Accepting waives your appeal right; when both parties accept, anyone can finalize immediately. Otherwise finalize unlocks after {when(m.appeal_deadline)}.</p>
          <button disabled={!!busy || !isParty || myAccepted} onClick={() => run("Accept verdict #" + id, (c) => write(c, "accept_verdict", [id]))}>
            {myAccepted ? "You accepted" : "Accept verdict"}
          </button>
          {me && !isParty && <span className="hint">Only the client or freelancer can accept or appeal.</span>}
          {!m.appealed && !bothAccepted && !deadlinePassed && (
            <form onSubmit={(e) => { e.preventDefault(); run("Appeal milestone #" + id, (c) => write(c, "appeal", [id, reason.trim()], bond)); }}>
              <label>Appeal reason (10–1000 characters)<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} placeholder="Which criterion was mis-scored, and what in the evidence shows it?" /></label>
              <p className="hint">Bond: exactly {fromWei(bond)} GEN (5% of the milestone). Refunded only if a fresh jury moves the score ≥5 points in your favour; otherwise forfeited to the other party. One appeal only.</p>
              <button className="ghost" disabled={!!busy || !isParty || reason.trim().length < 10}>Appeal with {fromWei(bond)} GEN bond</button>
            </form>
          )}
          {bothAccepted && <p className="ok">Both parties accepted — ready to finalize.</p>}
        </div>
      )}

      {m.status === "appealed" && (
        <div className="subbox">
          <h3>Re-judge the appeal</h3>
          <p className="hint">Anyone can call this. A fresh jury re-scores the same evidence; the new verdict is final.</p>
          <button disabled={!!busy || !me} onClick={() => run("Rejudge milestone #" + id, (c) => write(c, "rejudge", [id]))}>Rejudge now</button>
        </div>
      )}

      {(m.status === "judged" || m.status === "final_judged") && (
        <div className="subbox">
          <h3>Finalize settlement</h3>
          <p className="hint">{finalizeReady
            ? `Pays the freelancer ${m.score}% (${fromWei((BigInt(m.amount) * BigInt(Math.max(0, Number(m.score)))) / 100n)} GEN) and refunds the rest to the client${m.appealed ? ", and settles the appeal bond" : ""}. Anyone can call this.`
            : "Locked until both parties accept the verdict or the appeal deadline passes."}</p>
          <button disabled={!!busy || !me || !finalizeReady} onClick={() => run("Finalize milestone #" + id, (c) => write(c, "finalize", [id]))}>Finalize and pay out</button>
        </div>
      )}

      {(m.status === "draft" || m.status === "funded") && (
        <div className="subbox">
          <h3>Cancel milestone</h3>
          <p className="hint">Either party, before evidence is submitted.{m.status === "funded" ? ` The ${fromWei(m.amount)} GEN escrow refunds to the client.` : ""} After submission the verdict path is the only exit.</p>
          <button className="danger" disabled={!!busy || !isParty}
            onClick={() => window.confirm("Cancel milestone #" + id + "? This cannot be undone.") && run("Cancel milestone #" + id, (c) => write(c, "cancel_milestone", [id]))}>
            Cancel milestone
          </button>
          {me && !isParty && <span className="hint">Only a party to the agreement can cancel.</span>}
        </div>
      )}
    </section>
  );
}

export default function Detail({ a, milestones, me, run, busy, go }) {
  const isClient = same(me, a.client);
  const cancellable = !["completed", "cancelled"].includes(a.status) &&
    (milestones || []).every((m) => ["draft", "funded", "cancelled"].includes(m.status));
  const total = (milestones || []).reduce((s, m) => s + BigInt(m.amount || 0), 0n);
  return (
    <section className="detail">
      <button className="ghost close" onClick={() => { window.location.hash = "agreements"; }}>Close</button>
      <h2>#{a.id} {a.title} <span className={"tag " + a.status}>{LABEL[a.status] || a.status}</span></h2>
      <p className="meta">Client {short(a.client)}{same(me, a.client) ? " (you)" : ""} · Freelancer {short(a.freelancer)}{same(me, a.freelancer) ? " (you)" : ""} · created {when(a.created_at)} · {(milestones || []).length} milestone(s) · {fromWei(total.toString())} GEN total</p>
      <p className="req">{a.description}</p>
      {(milestones || []).length === 0 && <p className="empty">No milestones yet.{isClient ? " Add the first one from the Create tab." : " The client adds milestones from the Create tab."}</p>}
      {(milestones || []).map((m) => <Milestone key={m.id + m.status} a={a} m={m} me={me} run={run} busy={busy} />)}
      {isClient && ["open", "active"].includes(a.status) && (
        <div className="subbox">
          <button className="ghost" onClick={() => go("create")}>Add a milestone</button>
          <button className="danger" disabled={!!busy || !cancellable}
            onClick={() => window.confirm("Cancel agreement #" + a.id + "? Funded milestones refund to you. This cannot be undone.") && run("Cancel agreement #" + a.id, (c) => write(c, "cancel_agreement", [Number(a.id)]))}>
            Cancel agreement
          </button>
          {!cancellable && <p className="hint">Cannot cancel: a milestone is past submission, so the verdict path is the only exit.</p>}
        </div>
      )}
    </section>
  );
}
