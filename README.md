# VerdictEscrow — AI-judged milestone escrow on GenLayer

Clients won't pay before work is proven; freelancers and grantees won't work
before payment is guaranteed. Platforms solve this by holding the money *and*
arbitrating — fees, bias, jurisdiction. A normal smart contract can hold
funds but cannot judge whether a pull request, a deployed site, or a research
report satisfies a plain-language spec.

**VerdictEscrow** is a multi-agreement, multi-milestone Intelligent Contract
that is the neutral party for both halves: funds are escrowed on-chain, the
acceptance rubric is locked before funding, and GenLayer validators fetch the
**live evidence** (PR, deployment, report) and score it criterion-by-criterion
under a custom equivalence rule. Payout is proportional to the score, either
party can appeal once with a 5% bond for a fresh-jury rejudgement, and every
settlement updates on-chain reputation. No admin key can release, redirect, or
re-score funds.

| | |
| --- | --- |
| Network | GenLayer Studionet (testnet) |
| Contract address | `0x835611B0332E316E9892b3C0b85dbE2bBA380142` ([Explorer](https://explorer-studio.genlayer.com/address/0x835611B0332E316E9892b3C0b85dbE2bBA380142) · [Studio](https://studio.genlayer.com/?import-contract=0x835611B0332E316E9892b3C0b85dbE2bBA380142)) |
| Contract source | `contract/verdict_escrow.py` (identical copy at the repository root: `verdict_escrow.py`) |
| Constructor arguments | None |
| Helper page | `verdict_escrow_helper.html` (static function list + Studio/explorer links) |
| Design rationale | `DECISIONS.md` |

## Flow

1. **Create** — the client calls `create_agreement(freelancer, title,
   description)` and receives an agreement id. One deployment serves many
   client/freelancer pairs.
2. **Lock the terms** — `add_milestone(agreement_id, title, spec, amount,
   rubric_json)` adds a milestone whose spec and weighted rubric (1–8
   criteria, positive integer weights summing to exactly 100) are locked
   forever. Nothing about the acceptance bar can move after funding.
3. **Fund** — `fund_milestone(milestone_id)` escrows **exactly** the
   milestone amount.
4. **Deliver** — the freelancer calls `submit_evidence(milestone_id,
   evidence_urls_json, evidence_note)` with 1–5 public https URLs (re-callable
   before judging; `evidence_version` increments). Hosts are classified
   `authoritative` vs `general` and stored on the milestone.
5. **Judge** — anyone calls `judge(milestone_id)`. Validators fetch every
   evidence URL live inside the nondeterministic block
   (`gl.nondet.web.render`) and score each criterion 0–100; the **contract**
   computes the weighted total and tier — LLM arithmetic is never trusted.
   Funds do not move yet; a 3-day appeal window opens.
6. **Accept or appeal** — each party may `accept_verdict(milestone_id)` to
   waive appeal (both waivers unlock settlement immediately), or either party
   may `appeal(milestone_id, reason)` once, posting a bond of exactly 5% of
   the milestone amount. Anyone then calls `rejudge(milestone_id)` for a
   fresh-jury re-score; the bond is refunded only if the score moves ≥ 5
   points in the appellant's favour.
7. **Settle** — anyone calls `finalize(milestone_id)`: proportional payout to
   the freelancer (`amount * score // 100`), remainder refunded to the client,
   bond disposition, and reputation updates for both parties.

Exits before submission: `cancel_milestone` (either party; funded escrow
refunds to the client) and `cancel_agreement` (client; only while no
milestone is past submission). After submission there is deliberately **no**
cancel path — delivered work cannot be rug-pulled, and neither side can be
held hostage because `judge()` and `finalize()` are permissionless.

Consensus uses a custom equivalence rule (`gl.vm.run_nondet_unsafe`): a
validator accepts the leader only if weighted totals differ by ≤ 10 points,
both totals are in the same payout tier, and every criterion differs by
≤ 25 points. If no evidence URL can be fetched at all, the verdict is a
deterministic zero ("unverifiable"), not an LLM opinion.

## Functions

### Write

| Function | Caller | Value | Effect |
| --- | --- | --- | --- |
| `create_agreement(freelancer: str, title: str, description: str) -> u256` | client | — | Agreement `open`; returns agreement id |
| `add_milestone(agreement_id: u256, title: str, spec: str, amount: u256, rubric_json: str) -> u256` | client | — | Milestone `draft`; spec + rubric locked |
| `fund_milestone(milestone_id: u256)` | client | exactly `amount` | Milestone `funded`, agreement `active` |
| `submit_evidence(milestone_id: u256, evidence_urls_json: str, evidence_note: str)` | freelancer | — | Milestone `submitted` |
| `judge(milestone_id: u256)` | anyone | — | Live fetch + rubric scoring → `judged`, appeal deadline set |
| `accept_verdict(milestone_id: u256)` | each party | — | Waives that party's appeal |
| `appeal(milestone_id: u256, reason: str)` | either party, once | exactly 5% bond | Milestone `appealed` |
| `rejudge(milestone_id: u256)` | anyone | — | Fresh jury re-scores → `final_judged` |
| `finalize(milestone_id: u256)` | anyone | — | Payout + refund + bond + reputation → `settled` |
| `cancel_milestone(milestone_id: u256)` | either party | — | Pre-submission cancel; escrow refunds to client |
| `cancel_agreement(agreement_id: u256)` | client | — | Cancels while nothing is past submission |
| `pause()` / `unpause()` | owner | — | Blocks new work only; judge/appeal/rejudge/finalize/cancel on existing milestones stay callable, never traps funds or appeal bonds |

### View (all return JSON strings; amounts are decimal strings)

| Function | Returns |
| --- | --- |
| `get_agreement(agreement_id: u256)` | Agreement record |
| `get_milestone(milestone_id: u256)` | Milestone record (spec, rubric, evidence, verdict, appeal) |
| `get_agreement_milestones(agreement_id: u256)` | The agreement's milestones |
| `get_reputation(party: str)` | Per-party reputation (both roles) |
| `get_platform_stats()` | Platform totals |
| `get_config()` | Every constant a frontend needs (tolerances, tiers, limits) |
| `preview_payout(amount: u256, score: u256)` | Deterministic payout/refund split |

## Statuses

Milestone:

```
draft ──fund──▶ funded ──submit──▶ submitted ──judge──▶ judged
  │                │                                     │  │
  └──cancel──▶ cancelled            appeal (5% bond) ────┘  │
                                              │              │
                                              ▼              │
                                           appealed ──rejudge──▶ final_judged
              judged ──(both accept | 3 days pass)──▶ finalize ◀──┘
                                              │
                                              ▼
                                           settled
```

Agreement: `open` → `active` (first funding) → `completed` (all milestones
terminal, ≥ 1 settled) or `cancelled` (none settled).

Score tiers (reputation/equivalence only; payout is always proportional):
0–39 `rejected`, 40–69 `partial`, 70–89 `accepted`, 90–100 `excellent`.

## Deploy and test

Test (offline unit tests, stdlib only — a stub `genlayer` module runs the
real leader/validator pair in-process):

```bash
python3 -m unittest discover -s tests -p "test_verdict_escrow.py" -v   # 22 tests
```

gltest (genlayer-test, Python ≥ 3.12; config and requirements live in
`tests/gltest/`):

```bash
pip install -r tests/gltest/requirements-test.txt
pytest tests/gltest/test_verdict_escrow_direct.py -v                    # Direct Mode, offline
GLTEST_STUDIO=1 gltest tests/gltest/test_verdict_escrow_studio.py --network studionet -v
```

Deploy: open [GenLayer Studio](https://studio.genlayer.com), paste
`contract/verdict_escrow.py` (no constructor arguments), deploy to Studionet,
and record the address in the table at the top of this README and in
`verdict_escrow_helper.html`. Testnet only — never use a mainnet key.

Five-minute demo: create an agreement → add a milestone (amount e.g. 10¹⁸,
rubric 60/40) → fund exactly → freelancer submits a real public GitHub PR URL
→ anyone calls `judge` → both parties `accept_verdict` → anyone calls
`finalize` and shows the proportional split plus `get_reputation` for both
parties. Variant: appeal with the 5% bond and `rejudge` to demo the dispute
path.

## Lint and deploy

```bash
python3 -m py_compile contract/verdict_escrow.py verdict_escrow.py tests/test_verdict_escrow.py
python3 -m unittest discover -s tests -p "test_verdict_escrow.py" -v
```

Keep the root `verdict_escrow.py` byte-identical to
`contract/verdict_escrow.py` whenever the contract changes. The contract pins
its runner on the first line (`# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }`), uses
GenVM-safe storage types only (`u256`, `TreeMap`, `Address`, `str`, `bool`),
and has no dependencies and no constructor arguments, so Studio deployment is
one paste. After deploying, update the **TBD** contract address above and in
`verdict_escrow_helper.html` (including the explorer link).

## Frontend

The `frontend/` directory is a Vercel-ready Vite + React + TypeScript app
that drives the full lifecycle above against a deployed contract. See
`frontend/README.md` for the complete guide.

- **Live mode** — set `VITE_CONTRACT_ADDRESS` to the deployed VerdictEscrow
  address (see `frontend/.env.example`). Reads come from Studionet via
  `genlayer-js` (`get_platform_stats`, `get_config`, `get_agreement`,
  `get_agreement_milestones`, `get_reputation`, `preview_payout`); writes are
  real wallet-signed transactions with hash + stage tracking
  (signing → submitted → accepted → finalized). Role is derived from the
  connected wallet vs each agreement's client/freelancer.
- **Demo mode** — with the variable unset, the same build serves clearly
  labelled sample data shaped exactly like the contract JSON, with an
  "Act as Client / Freelancer / Keeper" switcher. No hash is invented and
  nothing is claimed to have happened on-chain.
- Every public method is wired in order, including the weighted-rubric
  editor (weights sum to exactly 100), exact-amount funding, authoritative /
  general evidence-host badges, per-criterion verdict panel, appeal countdown
  with the exact 5% bond, and cancel/pause exits.

Run locally:

```bash
cd frontend
npm install
cp .env.example .env.local   # set VITE_CONTRACT_ADDRESS, or leave empty for demo
npm run dev
```

Deploy on Vercel: import the `frontend/` folder as a Vercel project
(framework preset **Vite**; `frontend/vercel.json` pins `npm run build` →
`dist` with an SPA rewrite), set `VITE_CONTRACT_ADDRESS=0x…` in Project →
Settings → Environment Variables (optionally `VITE_GENLAYER_RPC_URL`), and
deploy. Frontend URL: **TBD**. Wallet signing happens in the visitor's own
injected wallet; the app holds no keys. Testnet only.

## Limitations

- The jury judges **evidence**, not ground truth: convincing but false public
  evidence can score well. Immutable, authoritative sources (commit SHAs,
  release tags, archived reports) are the mitigation, as with any human
  arbiter. Agreeing an evidence allowlist in the locked spec text makes it
  enforceable without the contract hard-coding one industry's sources.
- Evidence must be public and fetchable as text; private repos, login walls,
  and purely visual work need a public mirror or recorded demo. Fetch size is
  capped at 4,000 chars per URL.
- There is no delivery deadline or late penalty, and judging/finalizing are
  keeper-called (anyone may call, but someone must).
- One appeal per milestone, re-judged from the same evidence (grounds are
  argument, not new evidence). This bounds griefing and delay.
- Party-supplied text is screened for known prompt-injection phrasing; a spec
  that legitimately discusses such phrases must rephrase. DNS rebinding and
  render-service behaviour are outside the contract's control; URL checks
  cover scheme, credentials, and IP literals.
- Scores are judgement calls within the equivalence tolerances, not exact
  measurements — the proportional payout and appeal bond are designed around
  that reality.
- Limits: 1–8 rubric criteria (weights sum to 100), 20 milestones per
  agreement, 1–5 evidence URLs (≤ 500 chars each), milestone amount ≤ 10²⁷
  base units, appeal window 3 days / bond 5% / minimum improvement 5 points.
