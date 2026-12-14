import { useCallback, useEffect, useState } from "react";
import { ADDRESS, NETWORK, errText, fromWei, read, short } from "./genlayer.js";
import { AGREEMENT_FILTERS, LABEL, same } from "./format.js";
import useWallet from "./useWallet.js";
import Wallet from "./components/Wallet.jsx";
import Rail from "./components/Rail.jsx";
import Detail from "./components/Detail.jsx";
import Create from "./components/Create.jsx";
import Home from "./components/Home.jsx";
import Stats from "./components/Stats.jsx";
import Reputation from "./components/Reputation.jsx";
import Admin from "./components/Admin.jsx";

const PAGES = ["home", "agreements", "create", "stats", "reputation", "admin"];
const parseHash = () => {
  const h = window.location.hash.replace(/^#/, "");
  const m = /^agreement-(\d+)$/.exec(h);
  if (m) return { tab: "agreements", selId: m[1] };
  return { tab: PAGES.includes(h) ? h : "home", selId: null };
};

export default function App() {
  const wallet = useWallet();                       // built-in or browser wallet
  const [stats, setStats] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [list, setList] = useState([]);             // [{ agreement, milestones }]
  const [filter, setFilter] = useState("");
  const [{ tab, selId }, setRoute] = useState(parseHash);
  const [loading, setLoading] = useState(true);
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState(null);             // { ok, text }

  const go = (t) => { window.location.hash = t; };
  useEffect(() => {
    const f = () => setRoute(parseHash());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);

  const refresh = useCallback(async () => {
    if (!ADDRESS) return;
    try {
      const [s, c] = await Promise.all([read("get_platform_stats"), read("get_config")]);
      setStats(s); setCfg(c);
      const ids = Array.from({ length: Number(s.agreements) || 0 }, (_, i) => i + 1);
      const settled = await Promise.allSettled(ids.map(async (id) => {
        const [agreement, milestones] = await Promise.all([
          read("get_agreement", [id]),
          read("get_agreement_milestones", [id]),
        ]);
        return { agreement, milestones: Array.isArray(milestones) ? milestones : [] };
      }));
      setList(settled.filter((r) => r.status === "fulfilled").map((r) => r.value).reverse());
    } catch (e) { setMsg({ ok: false, text: "Could not read the contract: " + errText(e) }); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const me = wallet?.account;
  const isOwner = same(me, stats?.owner);
  const shown = list.filter(({ agreement }) => !filter || agreement.status === filter);
  const sel = list.find(({ agreement }) => String(agreement.id) === String(selId)) || null;

  async function run(label, fn) {
    if (!wallet.client) return setMsg({ ok: false, text: wallet.mode === "burner-locked" ? "Unlock your wallet first." : "Connect your wallet first." });
    setBusy(label); setMsg(null);
    const note = (ok, hash) => setLog((l) => [{ label, ok, hash, at: Date.now() }, ...l].slice(0, 8));
    try { const hash = await fn(wallet.client); note(true, hash); setMsg({ ok: true, text: `${label} confirmed.` }); await refresh(); wallet.refreshBalance(); }
    catch (e) { note(false); setMsg({ ok: false, text: `${label} failed: ${errText(e)}` }); }
    finally { setBusy(""); }
  }
  if (!ADDRESS) return <main className="wrap"><h1>VerdictEscrow</h1><p className="err">Set VITE_CONTRACT_ADDRESS in frontend/.env and restart.</p></main>;

  return (
    <main className="wrap">
      <header className="top">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v3" /><path d="M5 21h14" /><path d="M12 6v15" />
              <path d="M12 6 5 8l-2 6a3.5 3.5 0 0 0 7 0L8 8" /><path d="m12 6 7 2 2 6a3.5 3.5 0 0 1-7 0l2-6" />
            </svg>
          </span>
          <div>
            <h1>VerdictEscrow</h1>
            <p className="sub">Milestone escrow judged by GenLayer validators, paid in GEN.</p>
          </div>
        </div>
        <Wallet wallet={wallet} isOwner={isOwner} />
      </header>

      {stats?.paused && <p className="banner">The contract is paused. You can still finalize judged milestones and cancel unsubmitted ones, so escrowed funds are never trapped.</p>}
      {stats && tab !== "home" && (
        <dl className="stats">
          <div><dt>Agreements</dt><dd>{stats.agreements}</dd></div>
          <div><dt>Milestones</dt><dd>{stats.milestones}</dd></div>
          <div><dt>Settled</dt><dd>{stats.settled}</dd></div>
          <div><dt>Escrowed</dt><dd>{fromWei(stats.total_escrowed)} GEN</dd></div>
          <div><dt>Paid out</dt><dd>{fromWei(stats.total_paid)} GEN</dd></div>
        </dl>
      )}

      <nav className="tabs" role="tablist">
        {["home", "agreements", "create", "stats", "reputation", ...(isOwner ? ["admin"] : [])].map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => go(t)}>
            {{ home: "Home", agreements: "Agreements", create: "Create", stats: "Stats", reputation: "Reputation", admin: "Admin" }[t]}
          </button>
        ))}
      </nav>
      {msg && <p className={msg.ok ? "ok" : "err"} role="status">{msg.text}</p>}
      {busy && <p className="hint" aria-busy="true">{busy}… waiting for the transaction to be accepted.</p>}

      {tab === "home" && <Home stats={stats} go={go} />}

      {tab === "agreements" && (
        <section>
          <div className="chips">
            {AGREEMENT_FILTERS.map((f) => (
              <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{f ? LABEL[f] : "All"}</button>
            ))}
          </div>
          {loading && <p className="empty" aria-busy="true">Loading agreements…</p>}
          {!loading && shown.length === 0 && <p className="empty">No agreements here yet. Create the first one from the Create tab.</p>}
          <div className="grid">
            {shown.map(({ agreement: a, milestones }) => {
              const total = milestones.reduce((s, m) => s + BigInt(m.amount || 0), 0n);
              const furthest = milestones.find((m) => !["settled", "cancelled"].includes(m.status)) || milestones[milestones.length - 1];
              return (
                <article key={a.id} className={"card" + (sel?.agreement.id === a.id ? " sel" : "")}>
                  <button className="cardbtn" onClick={() => { window.location.hash = "agreement-" + a.id; }}>
                    <strong>#{a.id} {a.title}</strong>
                    <span className="repo">{short(a.client)} → {short(a.freelancer)} · {milestones.length} milestone(s)</span>
                    <span className="reward">{fromWei(total.toString())} GEN</span>
                    <span className={"tag " + a.status}>{LABEL[a.status] || a.status}</span>
                    {furthest && <Rail status={furthest.status} />}
                  </button>
                </article>
              );
            })}
          </div>
          {sel && <Detail key={sel.agreement.id} a={sel.agreement} milestones={sel.milestones} me={me} run={run} busy={busy} go={go} />}
          {!loading && selId && !sel && <p className="empty">Agreement #{selId} not found.</p>}
        </section>
      )}

      {tab === "create" && <Create me={me} agreements={list.map((x) => x.agreement)} run={run} busy={busy} go={go} />}
      {tab === "stats" && <Stats stats={stats} cfg={cfg} />}
      {tab === "reputation" && <Reputation me={me} />}
      {tab === "admin" && (isOwner
        ? <Admin stats={stats} cfg={cfg} run={run} busy={busy} />
        : <p className="empty">Admin is owner-only. Connect the owner wallet{stats ? ` (${short(stats.owner)})` : ""} to pause or unpause.</p>)}

      {log.length > 0 && (
        <aside className="log" aria-label="Recent activity">
          <h3>Recent activity</h3>
          <ul>{log.map((x) => <li key={x.at} className={x.ok ? "ok" : "err"}>{x.label}: {x.ok ? "confirmed" : "failed"}{x.hash ? ` · tx ${short(x.hash)}` : ""} · {new Date(x.at).toLocaleTimeString()}</li>)}</ul>
        </aside>
      )}
      <footer className="foot">Contract {short(ADDRESS)} on {NETWORK}. Amounts are in GEN. This software is unaudited: use small amounts.</footer>
    </main>
  );
}
