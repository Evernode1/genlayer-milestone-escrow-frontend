import { useEffect, useState } from "react";
import { errText, fromWei, read, short } from "../genlayer.js";
import { isAddr } from "../format.js";

export default function Reputation({ me }) {
  const [who, setWho] = useState("");
  const [rep, setRep] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { if (me && !who) setWho(me); }, [me]); // eslint-disable-line

  async function lookup(addr) {
    const a = (addr || who).trim();
    setErr(""); setRep(null);
    if (!isAddr(a)) return setErr("Enter a valid 0x address.");
    try { setRep(await read("get_reputation", [a])); } catch (e) { setErr(errText(e)); }
  }

  const f = rep?.as_freelancer, c = rep?.as_client;
  const tiers = f ? [["excellent", f.excellent], ["accepted", f.accepted], ["partial", f.partial], ["rejected", f.rejected]] : [];
  return (
    <section>
      <h2>Reputation</h2>
      <p className="hint">On-chain track record from settled milestones, via <code>get_reputation</code>. A wallet with no settlements returns zeroes.</p>
      <label>Wallet address<input value={who} onChange={(e) => setWho(e.target.value)} placeholder="0x..." /></label>
      {who && !isAddr(who.trim()) && <p className="err">Enter a valid 0x address (42 characters).</p>}
      <button disabled={!isAddr(who.trim())} onClick={() => lookup()}>Look up reputation</button>
      {me && <button className="ghost" onClick={() => { setWho(me); lookup(me); }}>Mine ({short(me)})</button>}
      {err && <p className="err">{err}</p>}
      {rep && (
        <>
          <h3>{short(rep.party)}</h3>
          <section>
            <h3>As freelancer</h3>
            <dl className="stats">
              <div><dt>Settled</dt><dd>{f.settled}</dd></div>
              <div><dt>Average score</dt><dd>{f.average_score}</dd></div>
              <div><dt>Earned</dt><dd>{fromWei(f.earned)} GEN</dd></div>
              <div><dt>Appeals won / lost</dt><dd>{f.appeals_won} / {f.appeals_lost}</dd></div>
            </dl>
            <span className="meta">Average score {f.average_score} / 100</span>
            <div className="bar ok"><i style={{ width: Math.min(100, Number(f.average_score) || 0) + "%" }} /></div>
            {tiers.map(([t, n]) => (
              <div key={t}><span className="meta">{t}: {n}</span>
                <div className={"bar " + (t === "rejected" ? "bad" : t === "partial" ? "" : "ok")}>
                  <i style={{ width: (Number(f.settled) ? (Number(n) * 100) / Number(f.settled) : 0) + "%" }} />
                </div></div>
            ))}
          </section>
          <section>
            <h3>As client</h3>
            <dl className="stats">
              <div><dt>Settled</dt><dd>{c.settled}</dd></div>
              <div><dt>Funded</dt><dd>{fromWei(c.funded)} GEN</dd></div>
              <div><dt>Refunded</dt><dd>{fromWei(c.refunded)} GEN</dd></div>
              <div><dt>Appeals won / lost</dt><dd>{c.appeals_won} / {c.appeals_lost}</dd></div>
            </dl>
          </section>
        </>
      )}
    </section>
  );
}
