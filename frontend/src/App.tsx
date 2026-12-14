import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CONTRACT_ADDRESS, IS_LIVE, appealBondWei, chain, connectWallet, disconnectWallet, ensureStudionet, fetchLiveState, getWalletState, onWalletChange,
  fetchPayoutPreview, fetchReputation, fmtGen, fmtWei, parseGen, shortAddr, weiToGen,
  type TxProgress,
} from './lib/chain';
import { DEMO_AGREEMENTS, DEMO_CLIENT, DEMO_CONFIG, DEMO_FREELANCER, demoReputation, demoStats } from './lib/demo';
import type {
  Agreement, ContractConfig, Milestone, MilestoneInput, PayoutPreview,
  PlatformStats, Reputation, RubricCriterion, TxRecord,
} from './lib/types';

type Role = 'client' | 'freelancer' | 'keeper';
const STEPS = ['Create', 'Add milestone', 'Fund exact', 'Evidence', 'Judge', 'Accept / Appeal', 'Rejudge', 'Finalize'] as const;

const stepIndex = (m: Milestone): number => ({
  draft: 2, funded: 3, submitted: 4, judged: 5, appealed: 6, final_judged: 7, settled: 8, cancelled: 8,
}[m.status] ?? 0);

const tierOf = (s: number) => (s <= 39 ? 'rejected' : s <= 69 ? 'partial' : s <= 89 ? 'accepted' : 'excellent');
const weighted = (rubric: RubricCriterion[], scores: number[]) =>
  Math.floor((rubric.reduce((sum, r, i) => sum + r.weight * (scores[i] ?? 0), 0) + 50) / 100);

function countdown(deadline: number, nowSec: number): string {
  const diff = deadline - nowSec;
  if (diff <= 0) return 'appeal window closed';
  const d = Math.floor(diff / 86400), h = Math.floor((diff % 86400) / 3600),
    min = Math.floor((diff % 3600) / 60), s = diff % 60;
  return `${d}d ${h}h ${min}m ${s}s left to appeal`;
}

const emptyMilestone = (): MilestoneInput => ({
  title: '', spec: '', amount_gen: '100',
  rubric: [
    { name: 'Functionality', description: 'The delivered work does everything the spec requires', weight: 60 },
    { name: 'Documentation', description: 'Usage, parameters and errors are documented', weight: 40 },
  ],
});

function validateMilestone(m: MilestoneInput): string | null {
  if (m.title.trim().length < 3) return 'Milestone title needs at least 3 characters.';
  if (m.spec.trim().length < 20) return 'Milestone spec needs at least 20 characters — it is locked on-chain and shown to the jury verbatim.';
  try { if (parseGen(m.amount_gen) <= 0n) return 'Amount must be positive.'; }
  catch { return 'Amount must be a positive GEN number.'; }
  if (m.rubric.length < 1 || m.rubric.length > 8) return 'Rubric needs 1–8 criteria.';
  const names = new Set<string>();
  let total = 0;
  for (const r of m.rubric) {
    if (!r.name.trim() || !r.description.trim()) return 'Every rubric criterion needs a name and description.';
    if (names.has(r.name.trim().toLowerCase())) return 'Rubric criterion names must be unique.';
    names.add(r.name.trim().toLowerCase());
    if (!Number.isInteger(r.weight) || r.weight < 1) return 'Rubric weights must be positive integers.';
    total += r.weight;
  }
  if (total !== 100) return `Rubric weights must sum to exactly 100 (currently ${total}).`;
  return null;
}

/* ---------------- small components ---------------- */

function RubricBuilder({ value, onChange }: { value: RubricCriterion[]; onChange: (r: RubricCriterion[]) => void }) {
  const total = value.reduce((s, r) => s + (Number(r.weight) || 0), 0);
  const set = (i: number, patch: Partial<RubricCriterion>) =>
    onChange(value.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="builder">
      <div className="builder-head">
        <span>Weighted rubric <em>(locked forever once added; jury scores each criterion 0–100)</em></span>
        <span className={total === 100 ? 'ok' : 'bad'}>{total}/100</span>
      </div>
      {value.map((r, i) => (
        <div className="rubric-row" key={i}>
          <input aria-label="Criterion name" placeholder="Criterion name" value={r.name}
            onChange={(e) => set(i, { name: e.target.value })} />
          <input aria-label="Criterion description" placeholder="What proves this criterion?" value={r.description}
            onChange={(e) => set(i, { description: e.target.value })} />
          <input aria-label="Weight" type="number" min={1} max={100} value={r.weight}
            onChange={(e) => set(i, { weight: Number(e.target.value) })} />
          <button type="button" className="icon-btn" disabled={value.length <= 1}
            onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove criterion">×</button>
        </div>
      ))}
      <button type="button" className="ghost" disabled={value.length >= 8}
        onClick={() => onChange([...value, { name: '', description: '', weight: 0 }])}>
        + Add criterion (max 8)
      </button>
    </div>
  );
}

function MilestoneBuilder({ value, onChange, onRemove }: {
  value: MilestoneInput; onChange: (m: MilestoneInput) => void; onRemove?: () => void;
}) {
  const set = (patch: Partial<MilestoneInput>) => onChange({ ...value, ...patch });
  return (
    <div className="milestone-builder">
      <div className="row-between">
        <strong>Milestone</strong>
        {onRemove && <button type="button" className="ghost danger" onClick={onRemove}>Remove</button>}
      </div>
      <label>Title<input value={value.title} maxLength={120} placeholder="e.g. Cursor pagination on every list endpoint"
        onChange={(e) => set({ title: e.target.value })} /></label>
      <label>Locked spec <em>(≥20 chars; agree your authoritative-evidence allowlist here)</em>
        <textarea rows={3} value={value.spec} maxLength={4000}
          placeholder="Evidence must include the merged PR on github.com/org/repo and the deployed build at https://…; screenshots alone do not count."
          onChange={(e) => set({ spec: e.target.value })} /></label>
      <label>Amount (GEN, funded exactly)<input value={value.amount_gen} inputMode="decimal"
        onChange={(e) => set({ amount_gen: e.target.value })} /></label>
      <RubricBuilder value={value.rubric} onChange={(rubric) => set({ rubric })} />
    </div>
  );
}

function Stepper({ milestone }: { milestone: Milestone }) {
  const current = stepIndex(milestone);
  return (
    <ol className="stepper" aria-label={`Lifecycle stage: ${milestone.status}`}>
      {STEPS.map((label, i) => (
        <li key={label} className={i < current ? 'done' : i === current ? 'current' : ''}>
          <span className="dot">{i < current ? '✓' : i + 1}</span>{label}
        </li>
      ))}
    </ol>
  );
}

function VerdictPanel({ m, preview }: { m: Milestone; preview: PayoutPreview | null }) {
  if (m.score < 0) return null;
  const pay = preview ? fmtWei(preview.pay) : fmtGen((m.amount_gen * m.score) / 100);
  const refund = preview ? fmtWei(preview.refund) : fmtGen(m.amount_gen - (m.amount_gen * m.score) / 100);
  return (
    <div className="verdict">
      <div className="score-ring" style={{ ['--p' as string]: `${m.score}%` }}>
        <strong>{m.score}</strong><span>/100</span>
      </div>
      <div className="verdict-body">
        <div className="row-between">
          <span className={`pill tier-${m.tier}`}>{m.tier}</span>
          <span className="muted">{m.status === 'settled'
            ? `settled · paid ${fmtWei(m.paid)} GEN · refunded ${fmtWei(m.refunded)} GEN`
            : `preview_payout → freelancer ${pay} GEN · client refund ${refund} GEN`}</span>
        </div>
        {m.reason && <p className="reason">“{m.reason}”</p>}
        {m.rubric.map((r, i) => (
          <div className="crit" key={r.name}>
            <span>{r.name} <em>· {r.weight}%</em></span>
            <div className="bar"><i style={{ width: `${m.scores[i] ?? 0}%` }} /></div>
            <b>{m.scores[i] ?? '—'}</b>
          </div>
        ))}
        <p className="muted small">Contract computes the weighted total from criterion scores — LLM arithmetic is never trusted.
          {m.appealed && <> Appeal: pre-appeal score {m.pre_appeal_score}, bond {fmtWei(m.appeal_bond)} GEN
            {m.status !== 'appealed' && (m.appeal_succeeded ? ' · appeal succeeded, bond returns to appellant' : ' · appeal failed, bond forfeits to counterparty')}.</>}</p>
      </div>
    </div>
  );
}

/* ---------------- main app ---------------- */

export default function App() {
  const [agreements, setAgreements] = useState<Agreement[]>(IS_LIVE ? [] : DEMO_AGREEMENTS);
  const [stats, setStats] = useState<PlatformStats | null>(IS_LIVE ? null : demoStats(DEMO_AGREEMENTS));
  const [config, setConfig] = useState<ContractConfig>(DEMO_CONFIG);
  const [loading, setLoading] = useState(IS_LIVE);
  const [error, setError] = useState('');
  const [wallet, setWallet] = useState('');
  const [walletChain, setWalletChain] = useState<number | null>(null);
  const syncWallet = useCallback(async () => {
    const st = await getWalletState().catch(() => null);
    setWallet(st?.address ?? ''); setWalletChain(st?.chainId ?? null);
  }, []);
  useEffect(() => { if (IS_LIVE) { void syncWallet(); return onWalletChange(() => void syncWallet()); } }, [syncWallet]);
  const [demoRole, setDemoRole] = useState<Role>('client');
  const [selectedId, setSelectedId] = useState<number>(IS_LIVE ? 0 : 1);
  const [openMilestone, setOpenMilestone] = useState<number>(2);
  const [txs, setTxs] = useState<TxRecord[]>([]);
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [nowSec, setNowSec] = useState(Math.floor(Date.now() / 1000));
  const [reps, setReps] = useState<Record<string, Reputation>>({});
  const [previews, setPreviews] = useState<Record<number, PayoutPreview>>({});
  const [evidence, setEvidence] = useState<Record<number, { urls: string; note: string }>>({});
  const [appealReason, setAppealReason] = useState<Record<number, string>>({});
  const [showAddMilestone, setShowAddMilestone] = useState(false);
  const [newMilestone, setNewMilestone] = useState<MilestoneInput>(emptyMilestone());
  const [createForm, setCreateForm] = useState({ freelancer: IS_LIVE ? '' : DEMO_FREELANCER, title: '', description: '' });
  const [createMilestones, setCreateMilestones] = useState<MilestoneInput[]>([emptyMilestone()]);
  const txSeq = useRef(0);
  const [route, setRoute] = useState(() => window.location.hash.replace('#/','') || 'home');
  useEffect(() => {
    const onHash = () => { setRoute(window.location.hash.replace('#/','') || 'home'); window.scrollTo({top:0}); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(()=>{ if(route==='add-milestone') setShowAddMilestone(true); },[route]);


  useEffect(() => {
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const refresh = useCallback(async () => {
    if (!IS_LIVE) return;
    setLoading(true);
    try {
      const live = await fetchLiveState();
      setAgreements(live.agreements); setStats(live.stats); setConfig(live.config); setError('');
      setSelectedId((prev) => (live.agreements.some((a) => a.id === prev) ? prev : live.agreements[0]?.id ?? 0));
    } catch (e) {
      setError(`Could not read contract ${CONTRACT_ADDRESS} on Studionet: ${e instanceof Error ? e.message : String(e)}`);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const selected = agreements.find((a) => a.id === selectedId) ?? agreements[0];

  // Reputation + payout previews for the selected agreement (live views; demo mirrors).
  useEffect(() => {
    if (!selected) return;
    const parties = [selected.client, selected.freelancer];
    if (!IS_LIVE) {
      setReps(Object.fromEntries(parties.map((p) => [p, demoReputation(p)])));
      return;
    }
    parties.forEach((p) => {
      if (!reps[p]) fetchReputation(p).then((r) => setReps((prev) => ({ ...prev, [p]: r }))).catch(() => undefined);
    });
    selected.milestones.filter((m) => m.score >= 0 && m.status !== 'settled').forEach((m) => {
      fetchPayoutPreview(m.amount, m.score)
        .then((pv) => setPreviews((prev) => ({ ...prev, [m.id]: pv }))).catch(() => undefined);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, agreements]);

  const roleFor = (a: Agreement): Role => {
    if (!IS_LIVE) return demoRole;
    if (wallet && wallet.toLowerCase() === a.client.toLowerCase()) return 'client';
    if (wallet && wallet.toLowerCase() === a.freelancer.toLowerCase()) return 'freelancer';
    return 'keeper';
  };

  /* ---- tx runner: one path for live (real hash + stages) and demo ---- */
  const runTx = async (label: string, liveFn: (p: TxProgress) => Promise<string>, demoFn: () => void) => {
    const id = `tx-${++txSeq.current}`;
    const record: TxRecord = { id, label, stage: IS_LIVE ? 'signing' : 'demo', at: new Date().toISOString(), demo: !IS_LIVE };
    setTxs((prev) => [record, ...prev].slice(0, 30));
    setBusy(label); setError('');
    const progress: TxProgress = (stage, hash, detail) =>
      setTxs((prev) => prev.map((t) => (t.id === id ? { ...t, stage, hash: hash ?? t.hash, detail } : t)));
    try {
      if (IS_LIVE) {
        if (!wallet) throw new Error('Connect your wallet first — writes are signed by your wallet on Studionet.');
        await liveFn(progress);
        await refresh();
      } else {
        await new Promise((r) => setTimeout(r, 650));
        demoFn();
        progress('demo', undefined, 'Simulated locally in demo mode — no transaction was sent and no hash exists.');
        setAgreements((prev) => { setStats(demoStats(prev)); return prev; });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      progress('failed', undefined, msg);
      setError(msg);
    } finally { setBusy(''); }
  };

  const patchMilestone = (agreementId: number, milestoneId: number, patch: (m: Milestone) => Milestone) =>
    setAgreements((prev) => prev.map((a) => a.id !== agreementId ? a : {
      ...a, milestones: a.milestones.map((m) => (m.id === milestoneId ? patch(m) : m)),
    }));

  const demoJudge = (m: Milestone, appealed: boolean): Partial<Milestone> => {
    const authoritative = m.evidence_source_kinds.filter((k) => k === 'authoritative').length;
    let scores = m.rubric.map((_, i) => Math.min(97, 68 + authoritative * 6 + m.evidence_urls.length * 3 + ((m.id * 7 + i * 11) % 14)));
    if (appealed) {
      const up = m.appellant.toLowerCase() === (selected?.freelancer ?? '').toLowerCase();
      scores = scores.map((s) => Math.max(0, Math.min(100, s + (up ? 9 : -8))));
    }
    const score = weighted(m.rubric, scores);
    const now = Math.floor(Date.now() / 1000);
    return {
      scores, score, tier: tierOf(score),
      reason: appealed
        ? 'Demo re-judgement by a fresh jury from the same evidence (simulated score).'
        : 'Demo verdict: evidence fetched and scored per criterion (simulated — in live mode GenLayer validators fetch the URLs and reach equivalence consensus).',
      judged_at: now, appeal_deadline: now + config.appeal_window_seconds,
      ...(appealed
        ? { status: 'final_judged', appeal_succeeded: Math.abs(score - m.pre_appeal_score) >= config.appeal_min_improvement && (score > m.pre_appeal_score) === (m.appellant.toLowerCase() === (selected?.freelancer ?? '').toLowerCase()) }
        : { status: 'judged', client_accepted: false, freelancer_accepted: false }),
    };
  };

  /* ---- actions (exact contract methods) ---- */
  const act = {
    fund: (a: Agreement, m: Milestone) => runTx(`fund_milestone(${m.id}) · exactly ${fmtWei(m.amount)} GEN`,
      (p) => chain.fundMilestone(wallet, m, p),
      () => patchMilestone(a.id, m.id, (x) => ({ ...x, status: 'funded' }))),
    evidence: (a: Agreement, m: Milestone) => {
      const form = evidence[m.id] ?? { urls: '', note: '' };
      const urls = form.urls.split('\n').map((u) => u.trim()).filter(Boolean);
      if (urls.length < 1 || urls.length > config.max_evidence_urls) { setError(`Submit 1–${config.max_evidence_urls} evidence URLs, one per line.`); return; }
      if (urls.some((u) => !u.startsWith('https://'))) { setError('Evidence URLs must be public https:// URLs (validators fetch them live).'); return; }
      if (new Set(urls).size !== urls.length) { setError('Evidence URLs must be unique.'); return; }
      const kinds = urls.map((u) => (/github\.com|gitlab\.com|bitbucket\.org|docs\.google\.com|drive\.google\.com|figma\.com|youtube\.com|vimeo\.com|loom\.com|huggingface\.co|kaggle\.com/.test(u) ? 'authoritative' : 'general'));
      void runTx(`submit_evidence(${m.id})`,
        (p) => chain.submitEvidence(wallet, m.id, urls, form.note, p),
        () => patchMilestone(a.id, m.id, (x) => ({
          ...x, status: 'submitted', evidence_urls: urls, evidence_source_kinds: kinds,
          evidence_note: form.note, evidence_version: x.evidence_version + 1,
        })));
    },
    judge: (a: Agreement, m: Milestone) => runTx(`judge(${m.id}) · validators fetch evidence live`,
      (p) => chain.judge(wallet, m.id, p),
      () => patchMilestone(a.id, m.id, (x) => ({ ...x, ...demoJudge(x, false) }))),
    accept: (a: Agreement, m: Milestone) => {
      const role = roleFor(a);
      if (role === 'keeper') { setError(IS_LIVE ? 'Only the client or freelancer can accept a verdict — connect that wallet.' : 'Switch the demo role to Client or Freelancer to accept.'); return; }
      void runTx(`accept_verdict(${m.id}) as ${role}`,
        (p) => chain.acceptVerdict(wallet, m.id, p),
        () => patchMilestone(a.id, m.id, (x) => ({ ...x, ...(role === 'client' ? { client_accepted: true } : { freelancer_accepted: true }) })));
    },
    appeal: (a: Agreement, m: Milestone) => {
      const reason = (appealReason[m.id] ?? '').trim();
      if (reason.length < 10) { setError('Appeal reason needs at least 10 characters — it goes to the fresh jury.'); return; }
      const role = roleFor(a);
      void runTx(`appeal(${m.id}) · exact 5% bond ${fmtWei(appealBondWei(m.amount))} GEN`,
        (p) => chain.appeal(wallet, m, reason, p),
        () => patchMilestone(a.id, m.id, (x) => ({
          ...x, status: 'appealed', appealed: true, appeal_reason: reason,
          appellant: role === 'freelancer' ? a.freelancer : a.client,
          appeal_bond: appealBondWei(x.amount).toString(), pre_appeal_score: x.score,
        })));
    },
    rejudge: (a: Agreement, m: Milestone) => runTx(`rejudge(${m.id}) · fresh jury, final verdict`,
      (p) => chain.rejudge(wallet, m.id, p),
      () => patchMilestone(a.id, m.id, (x) => ({ ...x, ...demoJudge(x, true) }))),
    finalize: (a: Agreement, m: Milestone) => runTx(`finalize(${m.id}) · proportional settle`,
      (p) => chain.finalize(wallet, m.id, p),
      () => patchMilestone(a.id, m.id, (x) => {
        const pay = (BigInt(x.amount) * BigInt(x.score)) / 100n;
        return { ...x, status: 'settled', paid: pay.toString(), refunded: (BigInt(x.amount) - pay).toString() };
      })),
    cancelMilestone: (a: Agreement, m: Milestone) => runTx(`cancel_milestone(${m.id})`,
      (p) => chain.cancelMilestone(wallet, m.id, p),
      () => patchMilestone(a.id, m.id, (x) => ({ ...x, status: 'cancelled', refunded: x.status === 'funded' ? x.amount : '0' }))),
    cancelAgreement: (a: Agreement) => runTx(`cancel_agreement(${a.id})`,
      (p) => chain.cancelAgreement(wallet, a.id, p),
      () => setAgreements((prev) => prev.map((x) => x.id !== a.id ? x : {
        ...x, status: 'cancelled',
        milestones: x.milestones.map((m) => ({ ...m, status: m.status === 'settled' ? m.status : 'cancelled' })),
      }))),
    addMilestone: (a: Agreement) => {
      const err = validateMilestone(newMilestone);
      if (err) { setError(err); return; }
      void runTx(`add_milestone(agreement ${a.id})`,
        (p) => chain.addMilestone(wallet, a.id, newMilestone, p),
        () => {
          const nextId = Math.max(0, ...agreements.flatMap((x) => x.milestones.map((m) => m.id))) + 1;
          setAgreements((prev) => prev.map((x) => x.id !== a.id ? x : {
            ...x, milestone_ids: [...x.milestone_ids, nextId],
            milestones: [...x.milestones, demoMilestone(nextId, a.id, newMilestone)],
          }));
          setOpenMilestone(nextId);
        }).then(() => { setShowAddMilestone(false); setNewMilestone(emptyMilestone()); });
    },
    create: async () => {
      if (!/^0x[0-9a-fA-F]{40}$/.test(createForm.freelancer.trim())) { setError('Freelancer must be a valid 0x address (different from the client).'); return; }
      if (createForm.title.trim().length < 3) { setError('Agreement title needs at least 3 characters.'); return; }
      if (createForm.description.trim().length < 10) { setError('Agreement description needs at least 10 characters.'); return; }
      for (const m of createMilestones) { const err = validateMilestone(m); if (err) { setError(err); return; } }
      const nextAgreementId = (stats?.agreements ?? agreements.length) + 1;
      await runTx(`create_agreement → add_milestone ×${createMilestones.length}`,
        async (p) => {
          const hash = await chain.createAgreement(wallet, createForm.freelancer.trim(), createForm.title.trim(), createForm.description.trim(), p);
          for (const m of createMilestones) await chain.addMilestone(wallet, nextAgreementId, m, p);
          return hash;
        },
        () => {
          let mid = Math.max(0, ...agreements.flatMap((x) => x.milestones.map((m) => m.id)));
          const milestones = createMilestones.map((m) => demoMilestone(++mid, nextAgreementId, m));
          setAgreements((prev) => [...prev, {
            id: nextAgreementId, client: DEMO_CLIENT, freelancer: createForm.freelancer.trim(),
            title: createForm.title.trim(), description: createForm.description.trim(),
            status: 'open', milestone_ids: milestones.map((m) => m.id),
            created_at: Math.floor(Date.now() / 1000), milestones,
          }]);
          setSelectedId(nextAgreementId); setOpenMilestone(milestones[0]?.id ?? 0);
        });
      if (IS_LIVE) setSelectedId(nextAgreementId);
      window.location.hash = '#/agreements';
    },
    pauseToggle: () => runTx(stats?.paused ? 'unpause()' : 'pause()',
      (p) => (stats?.paused ? chain.unpause(wallet, p) : chain.pause(wallet, p)),
      () => setStats((s) => (s ? { ...s, paused: !s.paused } : s))),
  };

  function demoMilestone(id: number, agreementId: number, m: MilestoneInput): Milestone {
    const amount = parseGen(m.amount_gen);
    return {
      id, agreement_id: agreementId, title: m.title.trim(), spec: m.spec.trim(),
      amount: amount.toString(), amount_gen: weiToGen(amount), rubric: m.rubric, status: 'draft',
      evidence_urls: [], evidence_source_kinds: [], evidence_note: '', evidence_version: 0,
      scores: [], score: -1, tier: '', reason: '', judged_at: 0, appeal_deadline: 0,
      client_accepted: false, freelancer_accepted: false, appealed: false, appellant: '',
      appeal_reason: '', appeal_bond: '0', pre_appeal_score: -1, appeal_succeeded: false,
      paid: '0', refunded: '0', created_at: Math.floor(Date.now() / 1000),
    };
  }

  const filtered = useMemo(() => agreements.filter((a) =>
    (filter === 'all' || a.status === filter) &&
    (`${a.title} ${a.description} ${a.client} ${a.freelancer}`.toLowerCase().includes(search.toLowerCase()))),
  [agreements, filter, search]);

  const isOwner = IS_LIVE ? wallet && stats && wallet.toLowerCase() === stats.owner.toLowerCase() : demoRole === 'client';

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/home"><span className="logo">V</span> Verdict<b>Escrow</b></a>
        <nav>{[['home','Home'],['dashboard','Dashboard'],['create','Create Agreement'],['add-milestone','Add Milestone'],['fund','Fund'],['evidence','Submit Evidence'],['judge','Judge'],['appeal','Appeal'],['finalize','Finalize / Settle'],['reputation','Reputation'],['stats','Stats']].map(([r,label])=>(
          <a key={r} href={`#/${r}`} className={route===r?'active':''}>{label}</a>))}</nav>
        {IS_LIVE ? (
          wallet ? (
            <span className="wallet-box">
              <span className={`wallet-pill ${walletChain === 61999 ? '' : 'wrong'}`} title={wallet}>
                ● {shortAddr(wallet)} · {walletChain === 61999 ? 'GenLayer Studionet' : `Wrong network (${walletChain ?? '?'})`}
              </span>
              {walletChain !== 61999 && <button className="ghost" onClick={() => ensureStudionet().then(syncWallet).catch((e) => setError(e instanceof Error ? e.message : String(e)))}>Switch to Studionet</button>}
              <button className="ghost" onClick={() => void disconnectWallet().then(() => { setWallet(''); setWalletChain(null); })}>Disconnect</button>
            </span>
          ) : (
            <button className="primary" disabled={!!busy} onClick={() =>
              connectWallet().then(syncWallet).catch((e) => setError(e instanceof Error ? e.message : String(e)))}>
              Connect MetaMask / Wallet
            </button>
          )
        ) : (
          <label className="role-switch">Act as
            <select value={demoRole} onChange={(e) => setDemoRole(e.target.value as Role)}>
              <option value="client">Client</option>
              <option value="freelancer">Freelancer</option>
              <option value="keeper">Keeper (anyone)</option>
            </select>
          </label>
        )}
      </header>

      <div className={`mode-banner ${IS_LIVE ? 'live' : 'demo'}`} role="status">
        {IS_LIVE ? (
          <>● <b>LIVE on GenLayer Studionet</b> — contract <code>{CONTRACT_ADDRESS}</code>. Reads come from
            get_platform_stats / get_agreement / get_agreement_milestones; every write below is a real signed transaction.</>
        ) : (
          <>◐ <b>DEMO MODE</b> — sample data, simulated actions, <b>no on-chain transactions and no fake hashes</b>.
            Set <code>VITE_CONTRACT_ADDRESS</code> to a deployed VerdictEscrow address to go live (see Deploy).</>
        )}
        {stats?.paused && <span className="paused-tag">Contract paused — finalize/cancel still work, funds cannot be trapped.</span>}
      </div>

      <main id="top" data-route={route}>
        <section className="hero" data-pages="home">
          <p className="eyebrow">GenLayer Intelligent Contract · Studionet · Equivalence Principle</p>
          <h1>Escrow that can actually <span className="grad">judge the work.</span></h1>
          <p className="lede">A client won’t pay before work is proven; a freelancer won’t work before payment is
            guaranteed. VerdictEscrow locks a weighted rubric before funding, escrows the GEN, then GenLayer
            validators <b>fetch the live evidence</b> — the merged PR, the deployed site, the report — and score it
            criterion by criterion. Payout is proportional to the verdict, with a bonded appeal to a fresh jury.
            No platform custody, no human arbiter, no admin key that can move funds.</p>
          <div className="hero-cta">
            <a className="primary btn" href="#/create">Create an agreement</a>
            <a className="ghost btn" href="#/dashboard">Open dashboard</a>
          </div>
          <ol className="lifecycle-strip">
            {['create_agreement', 'add_milestone', 'fund_milestone (exact)', 'submit_evidence', 'judge', 'accept_verdict / appeal (5% bond)', 'rejudge', 'finalize'].map((s, i) => (
              <li key={s}><span>{i + 1}</span>{s}</li>
            ))}
          </ol>
          <div className="feature-grid">
            {[['create','Create Agreement','Lock parties, title and milestones with weighted rubrics.'],['fund','Fund Escrow','Client funds each milestone with the exact GEN amount.'],['evidence','Submit Evidence','Freelancer files live evidence URLs for validators.'],['judge','AI Judge','Validators fetch evidence and score every criterion.'],['appeal','Bonded Appeal','5% bond, fresh jury, final re-judgement.'],['finalize','Finalize / Settle','Proportional payout and refund in one transaction.'],['reputation','Reputation','On-chain track record for clients and freelancers.'],['stats','Platform Stats','Escrowed, paid, refunded and appeal analytics.']].map(([r,t,d])=>(
              <a key={r} className="feature-card" href={`#/${r}`}><b>{t}</b><span>{d}</span></a>))}
          </div>
        </section>

        {error && <div className="alert" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss">×</button></div>}
        {loading && <p className="muted pad">Reading contract state from Studionet…</p>}

        <section id="dashboard" className="section" data-pages="home dashboard stats">
          <div className="row-between">
            <h2>Platform dashboard {IS_LIVE ? <span className="pill live-pill">live · get_platform_stats()</span> : <span className="pill demo-pill">demo data</span>}</h2>
            <div className="row-gap">
              {IS_LIVE && <button className="ghost" onClick={() => void refresh()} disabled={loading}>↻ Refresh from chain</button>}
              {isOwner && <button className="ghost" disabled={!!busy} onClick={() => void act.pauseToggle()}>
                {stats?.paused ? 'Unpause contract' : 'Pause contract (owner)'}</button>}
            </div>
          </div>
          {stats && (
            <div className="stats-grid">
              {[
                ['Agreements', String(stats.agreements)], ['Milestones', String(stats.milestones)],
                ['Settled', String(stats.settled)], ['Appeals', String(stats.appeals)],
                ['Escrowed (GEN)', fmtWei(stats.total_escrowed)], ['Paid to freelancers', fmtWei(stats.total_paid)],
                ['Refunded to clients', fmtWei(stats.total_refunded)], ['Bonds forfeited', fmtWei(stats.total_bonds_forfeited)],
              ].map(([label, value]) => (
                <div className="stat" key={label}><strong>{value}</strong><span>{label}</span></div>
              ))}
            </div>
          )}
          <p className="muted small">
            Contract config {IS_LIVE ? '(get_config())' : '(mirrors get_config())'}: appeal window {config.appeal_window_seconds / 86400} days ·
            bond {config.appeal_bond_bps / 100}% · appeal must move score ≥ {config.appeal_min_improvement} pts ·
            equivalence: totals within {config.score_tolerance}, per-criterion within {config.criterion_tolerance}, same tier ·
            tiers {Object.entries(config.tiers).map(([t, r]) => `${t} ${r}`).join(' · ')}
            {stats && <> · owner <code>{shortAddr(stats.owner)}</code> (pause only)</>}
          </p>
        </section>

        {['add-milestone','fund','evidence','judge','appeal','finalize','reputation'].includes(route) && (
          <div className="page-head"><h2>{{'add-milestone':'Add Milestone',fund:'Fund Milestone',evidence:'Submit Evidence',judge:'Judge Milestone',appeal:'Appeal Verdict',finalize:'Finalize / Settle',reputation:'Reputation'}[route]}</h2>
          <p>Select an agreement and milestone below — only the actions for this step are shown. Every button calls the deployed VerdictEscrow contract directly.</p></div>
        )}
        {route==='stats' && stats && (
          <div className="chart-card"><h2>Platform Stats</h2>
            {([['Escrowed',stats.total_escrowed],['Paid to freelancers',stats.total_paid],['Refunded to clients',stats.total_refunded],['Bonds forfeited',stats.total_bonds_forfeited]] as const).map(([label,val])=>{
              const max=Math.max(1,...[stats.total_escrowed,stats.total_paid,stats.total_refunded,stats.total_bonds_forfeited].map((x)=>Number(BigInt(x)/10n**12n)));
              const cur=Number(BigInt(val)/10n**12n);
              return (<div className="chart-row" key={label}><span>{label}</span><div className="chart-bar"><i style={{width:`${Math.max(2,(cur/max)*100)}%`}}/></div><b>{fmtWei(val)} GEN</b></div>);})}
            <p className="muted small">{stats.agreements} agreements · {stats.milestones} milestones · {stats.settled} settled · {stats.appeals} appeals — read live from get_platform_stats().</p>
          </div>
        )}
        <section id="agreements" className="section" data-pages="agreements add-milestone fund evidence judge appeal finalize reputation">
          <h2>Agreements</h2>
          <div className="toolbar">
            <input placeholder="Search title, description, address…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by status">
              {['all', 'open', 'active', 'completed', 'cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="layout">
            <div className="agreement-list">
              {filtered.length === 0 && <p className="muted pad">{IS_LIVE ? 'No agreements on-chain yet — create the first one below.' : 'No demo agreements match.'}</p>}
              {filtered.map((a) => (
                <button key={a.id} className={`agreement-card ${selected?.id === a.id ? 'selected' : ''}`}
                  onClick={() => { setSelectedId(a.id); setOpenMilestone(a.milestones[0]?.id ?? 0); }}>
                  <div className="row-between"><b>#{a.id} {a.title}</b><span className={`pill st-${a.status}`}>{a.status}</span></div>
                  <span className="muted small">{a.milestones.length} milestone{a.milestones.length === 1 ? '' : 's'} ·
                    {' '}{fmtGen(a.milestones.reduce((s, m) => s + m.amount_gen, 0))} GEN total ·
                    {' '}client {shortAddr(a.client)} → freelancer {shortAddr(a.freelancer)}</span>
                  <span className="mini-progress">
                    {a.milestones.map((m) => <i key={m.id} className={`seg st-${m.status}`} title={`#${m.id} ${m.title}: ${m.status}`} />)}
                  </span>
                </button>
              ))}
            </div>

            {selected && (
              <article className="detail">
                <div className="row-between">
                  <h3>#{selected.id} {selected.title}</h3>
                  <span className={`pill st-${selected.status}`}>{selected.status}</span>
                </div>
                <p>{selected.description}</p>
                <p className="muted small">Client <code>{selected.client}</code> · Freelancer <code>{selected.freelancer}</code>
                  {' '}· you are acting as <b>{roleFor(selected)}</b>{IS_LIVE && !wallet ? ' (connect wallet to sign)' : ''}</p>

                <div className="rep-grid">
                  {([['Client', selected.client], ['Freelancer', selected.freelancer]] as const).map(([label, party]) => {
                    const rep = reps[party];
                    return (
                      <div className="rep" key={party}>
                        <b>{label} reputation</b> <span className="muted small">{IS_LIVE ? 'get_reputation()' : 'demo'}</span>
                        {rep ? <span className="small">
                          as freelancer: {rep.as_freelancer.settled} settled · avg {rep.as_freelancer.average_score}/100 ·
                          earned {fmtWei(rep.as_freelancer.earned)} GEN · appeals {rep.as_freelancer.appeals_won}W/{rep.as_freelancer.appeals_lost}L<br />
                          as client: {rep.as_client.settled} settled · funded {fmtWei(rep.as_client.funded)} GEN ·
                          refunded {fmtWei(rep.as_client.refunded)} GEN
                        </span> : <span className="small muted">loading…</span>}
                      </div>
                    );
                  })}
                </div>

                {selected.milestones.map((m) => {
                  const role = roleFor(selected);
                  const open = openMilestone === m.id;
                  const bothAccepted = m.client_accepted && m.freelancer_accepted;
                  const windowOpen = m.status === 'judged' && nowSec <= m.appeal_deadline;
                  const canFinalize = m.status === 'final_judged' || (m.status === 'judged' && (bothAccepted || !windowOpen));
                  return (
                    <div className={`milestone ${open ? 'open' : ''}`} key={m.id}>
                      <button className="milestone-head" onClick={() => setOpenMilestone(open ? 0 : m.id)}>
                        <span><b>Milestone #{m.id} · {m.title}</b><br />
                          <span className="muted small">{fmtWei(m.amount)} GEN · exact funding · 5% appeal bond = {fmtWei(appealBondWei(m.amount))} GEN</span></span>
                        <span className={`pill st-${m.status}`}>{m.status}{m.score >= 0 ? ` · ${m.score}/100 ${m.tier}` : ''}</span>
                      </button>
                      {open && (
                        <div className="milestone-body">
                          <Stepper milestone={m} />
                          <p className="spec"><b>Locked spec.</b> {m.spec}</p>
                          <div className="rubric-list">
                            {m.rubric.map((r) => (
                              <span key={r.name} title={r.description}>{r.name} <em>{r.weight}%</em></span>
                            ))}
                          </div>

                          {m.evidence_urls.length > 0 && (
                            <div className="evidence">
                              <b>Evidence</b> <span className="muted small">v{m.evidence_version} · fetched live by validators at judge time</span>
                              <ul>
                                {m.evidence_urls.map((u, i) => (
                                  <li key={u}><a href={u} target="_blank" rel="noreferrer">{u}</a>
                                    <span className={`pill kind-${m.evidence_source_kinds[i] ?? 'general'}`}>{m.evidence_source_kinds[i] ?? 'general'}</span></li>
                                ))}
                              </ul>
                              {m.evidence_note && <p className="muted small">Freelancer note (unverified claim): {m.evidence_note}</p>}
                            </div>
                          )}

                          <VerdictPanel m={m} preview={previews[m.id] ?? null} />

                          {m.status === 'judged' && (
                            <div className="appeal-box">
                              <b>⏳ {countdown(m.appeal_deadline, nowSec)}</b>
                              <span className="small"> Funds stay escrowed until both parties accept, the window closes,
                                or an appeal is re-judged. Client accepted: {m.client_accepted ? '✓' : '—'} ·
                                Freelancer accepted: {m.freelancer_accepted ? '✓' : '—'}.
                                {bothAccepted && ' Both accepted — finalize now for instant settlement (no 3-day wait).'}</span>
                            </div>
                          )}
                          {m.status === 'appealed' && (
                            <div className="appeal-box"><b>Appealed</b><span className="small"> by {shortAddr(m.appellant)} ·
                              bond {fmtWei(m.appeal_bond)} GEN escrowed · grounds: “{m.appeal_reason}” ·
                              bond returns only if the score moves ≥ {config.appeal_min_improvement} pts in the appellant’s favour.</span></div>
                          )}

                          <div className="actions">
                            {m.status === 'draft' && (
                              <button className="primary" disabled={!!busy || role !== 'client'} title={role !== 'client' ? 'Only the client can fund' : ''}
                                data-action="fund" onClick={() => void act.fund(selected, m)}>Fund exactly {fmtWei(m.amount)} GEN</button>
                            )}
                            {m.status === 'submitted' && (
                              <button data-action="judge" className="primary" disabled={!!busy} onClick={() => void act.judge(selected, m)}>
                                Judge — validators fetch evidence live</button>
                            )}
                            {m.status === 'judged' && (
                              <button data-action="finalize" className="primary" disabled={!!busy || role === 'keeper'} onClick={() => act.accept(selected, m)}>
                                Accept verdict as {role === 'keeper' ? 'party' : role} (waive appeal)</button>
                            )}
                            {m.status === 'appealed' && (
                              <button data-action="appeal judge" className="primary" disabled={!!busy} onClick={() => void act.rejudge(selected, m)}>
                                Rejudge — fresh jury, final</button>
                            )}
                            {(m.status === 'judged' || m.status === 'final_judged') && (
                              <button data-action="finalize" className={canFinalize ? 'primary' : 'ghost'} disabled={!!busy || !canFinalize}
                                title={canFinalize ? '' : 'Locked until both accept or the appeal window closes'}
                                onClick={() => void act.finalize(selected, m)}>
                                Finalize & settle proportionally</button>
                            )}
                            {(m.status === 'draft' || m.status === 'funded') && (
                              <button className="ghost danger" disabled={!!busy || role === 'keeper'}
                                onClick={() => void act.cancelMilestone(selected, m)}>
                                Cancel milestone{m.status === 'funded' ? ' (refund client)' : ''}</button>
                            )}
                          </div>
                          {(m.status === 'draft' || m.status === 'funded') && role !== 'client' && (
                            <p className="muted small">Funding is client-only and must equal the milestone amount to the base unit.</p>
                          )}

                          {(m.status === 'funded' || m.status === 'submitted') && (
                            <form data-action="evidence" className="inline-form" onSubmit={(e) => { e.preventDefault(); act.evidence(selected, m); }}>
                              <b>{m.status === 'submitted' ? 'Update evidence (pre-judgement)' : 'Submit evidence'} — freelancer only</b>
                              <textarea rows={3} placeholder={'1–5 public https URLs, one per line\ne.g. https://github.com/org/repo/pull/12'}
                                value={(evidence[m.id] ?? { urls: m.evidence_urls.join('\n'), note: m.evidence_note }).urls}
                                onChange={(e) => setEvidence((prev) => ({ ...prev, [m.id]: { urls: e.target.value, note: prev[m.id]?.note ?? m.evidence_note } }))} />
                              <input placeholder="Note for the jury (unverified claim, ≤1000 chars)"
                                value={(evidence[m.id] ?? { urls: '', note: m.evidence_note }).note}
                                onChange={(e) => setEvidence((prev) => ({ ...prev, [m.id]: { urls: prev[m.id]?.urls ?? m.evidence_urls.join('\n'), note: e.target.value } }))} />
                              <button className="primary" disabled={!!busy || role !== 'freelancer'}
                                title={role !== 'freelancer' ? 'Only the freelancer can submit evidence' : ''}>
                                submit_evidence({m.id})</button>
                              {role !== 'freelancer' && <span className="muted small">Switch to the freelancer {IS_LIVE ? 'wallet' : 'demo role'} to submit.</span>}
                            </form>
                          )}

                          {m.status === 'judged' && windowOpen && !bothAccepted && (
                            <form data-action="appeal" className="inline-form" onSubmit={(e) => { e.preventDefault(); act.appeal(selected, m); }}>
                              <b>Appeal once — exact 5% bond ({fmtWei(appealBondWei(m.amount))} GEN)</b>
                              <span className="muted small">Fresh jury re-scores the same evidence. Bond refunded only if the
                                score moves ≥ {config.appeal_min_improvement} points in your favour; otherwise it forfeits to the counterparty.</span>
                              <textarea rows={2} placeholder="Grounds for appeal (≥10 chars, shown to the fresh jury)"
                                value={appealReason[m.id] ?? ''}
                                onChange={(e) => setAppealReason((prev) => ({ ...prev, [m.id]: e.target.value }))} />
                              <button className="ghost" disabled={!!busy || role === 'keeper'}>
                                appeal({m.id}) + {fmtWei(appealBondWei(m.amount))} GEN bond</button>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="row-gap pad-top">
                  <button className="ghost" onClick={() => setShowAddMilestone((v) => !v)}>
                    {showAddMilestone ? 'Close' : '+ Add milestone to this agreement'}</button>
                  {['open', 'active'].includes(selected.status) && (
                    <button className="ghost danger" disabled={!!busy || roleFor(selected) !== 'client'}
                      title="Client only; blocked once any milestone is past submission"
                      onClick={() => void act.cancelAgreement(selected)}>Cancel agreement</button>
                  )}
                </div>
                {showAddMilestone && (
                  <div className="inline-form">
                    <MilestoneBuilder value={newMilestone} onChange={setNewMilestone} />
                    <button className="primary" disabled={!!busy || roleFor(selected) !== 'client'}
                      onClick={() => act.addMilestone(selected)}>add_milestone({selected.id}) — locks spec + rubric</button>
                    {roleFor(selected) !== 'client' && <span className="muted small">Only the client can add milestones.</span>}
                  </div>
                )}
              </article>
            )}
          </div>
        </section>

        <section id="create" className="section" data-pages="create">
          <h2>Create agreement {IS_LIVE ? '' : <span className="pill demo-pill">demo — simulated</span>}</h2>
          <p className="muted">One flow, real contract calls in order: <code>create_agreement(freelancer, title, description)</code>,
            then <code>add_milestone(agreement_id, title, spec, amount, rubric_json)</code> per milestone.
            Funding is a separate exact-amount step per milestone, so a freelancer can verify the locked rubric before starting.</p>
          <div className="create-grid">
            <div className="card">
              <label>Freelancer address<input value={createForm.freelancer} placeholder="0x…"
                onChange={(e) => setCreateForm({ ...createForm, freelancer: e.target.value })} /></label>
              <label>Agreement title<input value={createForm.title} maxLength={120} placeholder="e.g. API pagination + docs"
                onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })} /></label>
              <label>Description<textarea rows={4} value={createForm.description} maxLength={2000}
                placeholder="What is being bought, and which authoritative sources will count as evidence?"
                onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })} /></label>
              <p className="muted small">Total across milestones: <b>{fmtGen(createMilestones.reduce((s, m) => s + (Number(m.amount_gen) || 0), 0))} GEN</b>
                {' '}(funded per milestone, exactly)</p>
              <button className="primary big" disabled={!!busy} onClick={() => void act.create()}>
                {busy ? `Working: ${busy}` : `Create agreement + ${createMilestones.length} milestone${createMilestones.length === 1 ? '' : 's'}`}
              </button>
              {IS_LIVE && !wallet && <p className="muted small">Connect your wallet first — the caller becomes the client.</p>}
            </div>
            <div className="stack">
              {createMilestones.map((m, i) => (
                <MilestoneBuilder key={i} value={m}
                  onChange={(next) => setCreateMilestones(createMilestones.map((x, j) => (j === i ? next : x)))}
                  onRemove={createMilestones.length > 1 ? () => setCreateMilestones(createMilestones.filter((_, j) => j !== i)) : undefined} />
              ))}
              <button className="ghost" disabled={createMilestones.length >= config.max_milestones_per_agreement}
                onClick={() => setCreateMilestones([...createMilestones, emptyMilestone()])}>
                + Add another milestone (max {config.max_milestones_per_agreement})</button>
            </div>
          </div>
        </section>

        <section className="section" aria-label="Transaction log" data-pages="dashboard stats">
          <h2>Transaction lifecycle {IS_LIVE ? '' : <span className="pill demo-pill">demo actions, no hashes</span>}</h2>
          {txs.length === 0
            ? <p className="muted">Every action above appears here with its stage — signing → submitted (hash) → accepted → finalized.
                Judging and finalizing are keeper-friendly: anyone may call them, so neither party can stall settlement.</p>
            : (
              <ul className="tx-log">
                {txs.map((t) => (
                  <li key={t.id} className={`tx stage-${t.stage}`}>
                    <span className="tx-stage">{t.demo ? 'demo' : t.stage}</span>
                    <span className="tx-label">{t.label}</span>
                    {t.hash && <code className="tx-hash" title={t.hash}>{t.hash.slice(0, 10)}…{t.hash.slice(-8)}
                      <button className="icon-btn" aria-label="Copy transaction hash"
                        onClick={() => void navigator.clipboard?.writeText(t.hash ?? '')}>⧉</button></code>}
                    <span className="muted small">{new Date(t.at).toLocaleTimeString()}</span>
                    {t.detail && <span className="tx-detail">{t.detail}</span>}
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section id="how" className="section" data-pages="home">
          <h2>How judging works — and why it needs GenLayer</h2>
          <div className="how-grid">
            {[
              ['1 · Rubric locked before money moves', 'Each milestone locks its spec and a weighted rubric (1–8 criteria, weights sum to 100) at add_milestone. There is no edit method — neither party, nor the owner, can move the goalposts after funding.'],
              ['2 · Validators fetch live, authoritative evidence', 'judge() renders every evidence URL inside the nondeterministic block. Hosts are classified authoritative (GitHub, Docs, Figma, explorers…) vs general, and the jury is told to prefer primary sources over self-asserted summaries. If nothing can be fetched, the verdict is a deterministic zero — not an LLM guess.'],
              ['3 · Custom equivalence, not string matching', 'Leader and validators score independently. A validator accepts only if weighted totals are within 10 points, in the same payout tier, and every criterion is within 25 — so disagreement cannot hide inside an average, and consensus can never straddle a tier boundary.'],
              ['4 · Contract does the maths', 'The LLM returns per-criterion scores only. The contract computes the weighted total, tier, proportional payout (score% to freelancer, remainder incl. dust refunded) and bond disposition deterministically. preview_payout() exposes the same maths to this UI.'],
              ['5 · Appeal market instead of take-it-or-leave-it', 'Funds wait 3 days — or zero days if both parties accept_verdict, which is how a live demo settles instantly. Either party may appeal once with an exact 5% bond; a fresh jury re-scores, and the bond is refunded only on a ≥5-point move in the appellant’s favour.'],
              ['6 · Safety invariants', 'Exact-amount funding and bonds; no cancel after submission (delivered work can’t be rug-pulled); pause blocks new work but never finalize/cancel, so escrow can never be trapped; evidence, spec and notes are injection-screened and wrapped as untrusted data for the jury.'],
            ].map(([title, body]) => (
              <div className="card" key={title}><h3>{title}</h3><p>{body}</p></div>
            ))}
          </div>
          <p className="muted small">Honest limits: the jury judges public, fetchable evidence, not ground truth — prefer immutable,
            authoritative references (merged PRs, commit SHAs, deployed builds). There is no delivery deadline in the contract;
            judging/finalizing are keeper-called. Scores are judgement calls within the equivalence tolerances, which is exactly
            why payout is proportional rather than all-or-nothing.</p>
        </section>

        <section id="deploy" className="section deploy" data-pages="home">
          <h2>Deploy this app on Vercel (live demo in ~2 minutes)</h2>
          <ol className="deploy-steps">
            <li><b>Deploy the contract</b> — paste <code>contract/verdict_escrow.py</code> into
              {' '}<a href="https://studio.genlayer.com" target="_blank" rel="noreferrer">GenLayer Studio</a> (Studionet, no constructor args) and copy the contract address.</li>
            <li><b>Import this folder</b> (<code>frontend/</code>) as a Vercel project. Framework preset: <b>Vite</b> —
              {' '}<code>vercel.json</code> already sets build command <code>npm run build</code> and output <code>dist</code>.</li>
            <li><b>Set the environment variable</b> in Vercel → Settings → Environment Variables:
              <pre>VITE_CONTRACT_ADDRESS=0x…your deployed VerdictEscrow address…</pre>
              Optionally <code>VITE_GENLAYER_RPC_URL</code> to override the Studionet RPC endpoint.</li>
            <li><b>Deploy.</b> With the variable set, the banner flips to LIVE and every button signs real Studionet
              transactions via genlayer-js. Without it, the same deployment serves the clearly-labelled demo —
              useful for reviewers before a contract address exists, never presented as on-chain.</li>
            <li><b>Run the 5-minute demo:</b> create → add milestone → fund exact → freelancer submits a real GitHub PR URL →
              judge → both parties accept_verdict → finalize. Settlement is instant; no 3-day wait.</li>
          </ol>
          <p className="muted small">Local: <code>cp .env.example .env.local</code>, set the address (or leave empty for demo),
            then <code>npm install &amp;&amp; npm run dev</code>. Testnet only — never use a mainnet key.</p>
        </section>
      </main>

      <footer>
        <span>VerdictEscrow · multi-agreement, multi-milestone, rubric-judged escrow on GenLayer</span>
        <span>{IS_LIVE ? <>Contract <code>{CONTRACT_ADDRESS}</code> · Studionet</> : 'Demo mode — set VITE_CONTRACT_ADDRESS for live Studionet data'}</span>
      </footer>
    </div>
  );
}
