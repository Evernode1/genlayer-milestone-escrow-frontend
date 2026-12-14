# VerdictEscrow frontend (`frontend/`)

Premium Vite + React + TypeScript frontend for the **VerdictEscrow** GenLayer
Intelligent Contract (`../contract/verdict_escrow.py`, documented in
`../README.md`). One deployment serves many client/freelancer pairs;
every milestone locks its own spec and weighted rubric, escrows an exact
amount, is judged from live-fetched evidence under a custom equivalence rule,
and settles proportionally — with a bonded appeal to a fresh jury.

## Live mode vs demo mode (read this first)

| | Live | Demo |
| --- | --- | --- |
| Trigger | `VITE_CONTRACT_ADDRESS` set to a deployed VerdictEscrow address | variable unset/empty |
| Data | Read from Studionet via `genlayer-js`: `get_platform_stats`, `get_config`, `get_agreement`, `get_agreement_milestones`, `get_reputation`, `preview_payout` | Built-in sample records shaped exactly like contract JSON |
| Writes | Real wallet-signed transactions with hash + stage tracking (signing → submitted → accepted → finalized) | Simulated locally; **no hash is invented** and every surface is labelled “Demo” |
| Role | Derived from the connected wallet vs each agreement’s client/freelancer | “Act as Client / Freelancer / Keeper” switcher, so the full flow can be walked through solo |

Demo mode exists so reviewers can explore the complete UX before a contract
address is available. It never claims anything happened on-chain.

## Full transaction lifecycle in the UI

Every public contract method is wired, in order, with the contract’s exact
rules enforced/explained client-side (the contract remains authoritative):

1. `create_agreement(freelancer, title, description)` — caller is the client.
2. `add_milestone(agreement_id, title, spec, amount, rubric_json)` — per-milestone
   builder with a weighted-rubric editor (1–8 criteria, integer weights summing
   to exactly 100, unique names). Spec + rubric lock forever.
3. `fund_milestone(milestone_id)` payable — sends **exactly** the milestone
   amount (base units from the on-chain record, not a re-typed number).
4. `submit_evidence(milestone_id, evidence_urls_json, evidence_note)` — freelancer
   only, 1–5 unique public https URLs; authoritative/general host badges mirror
   the contract’s classification. Re-submittable before judging.
5. `judge(milestone_id)` — anyone (keeper). Validators fetch evidence live and
   score each criterion; the verdict panel shows per-criterion scores, the
   contract-computed weighted total, tier, reason, and a `preview_payout`
   split (live view call, not reimplemented maths).
6. Appeal window — live countdown to `appeal_deadline` (3 days from
   `get_config`). `accept_verdict(milestone_id)` per party; both acceptances
   unlock instant settlement, which is how a live demo finishes in minutes.
   `appeal(milestone_id, reason)` payable sends **exactly** the 5% bond
   (`amount * 500 // 10000`, min 1 base unit).
7. `rejudge(milestone_id)` — fresh jury, final verdict, bond disposition shown.
8. `finalize(milestone_id)` — anyone; proportional payout + refund + bond +
   reputation. Button is disabled with an explanation until the contract
   would accept it.
9. Exits/admin: `cancel_milestone`, `cancel_agreement` (pre-submission only),
   owner-only `pause`/`unpause` (pause never blocks finalize/cancel).

Also shown: platform stats, contract config (tolerances, tiers, limits),
per-party reputation for both sides, agreement search/filter, per-milestone
lifecycle stepper, and a transaction log with copyable hashes in live mode.

### How live reads enumerate agreements

Agreement/milestone IDs are sequential from 1 and there is no list view, so
the app reads `get_platform_stats().agreements` as the count, then joins
`get_agreement(id)` + `get_agreement_milestones(id)` for `id = 1..count`.
Amounts inside contract JSON are base-unit decimal strings; the UI converts
to GEN (18 decimals) only for display and exact-value sends.

## Run locally

```bash
cd frontend
npm install
cp .env.example .env.local   # set VITE_CONTRACT_ADDRESS, or leave empty for demo
npm run dev
```

Scripts: `dev`, `build` (`tsc -b && vite build`), `preview`, `typecheck`.

## Deploy on Vercel

1. Deploy `../contract/verdict_escrow.py` in
   [GenLayer Studio](https://studio.genlayer.com) (Studionet, **no constructor
   arguments**) and copy the contract address.
2. Import this `frontend/` folder as a Vercel project (framework preset **Vite**).
   `vercel.json` already pins `npm run build` → `dist` with an SPA rewrite.
3. Vercel → Project → Settings → Environment Variables:
   `VITE_CONTRACT_ADDRESS=0x…` (optionally `VITE_GENLAYER_RPC_URL` to override
   the Studionet RPC endpoint bundled with `genlayer-js`).
4. Deploy. With the variable set the banner flips to **LIVE on GenLayer
   Studionet**; without it the same build serves the labelled demo.
5. Five-minute demo: create → add milestone → fund exact → freelancer submits
   a real public GitHub PR URL → judge → both parties accept → finalize.

Testnet only. Never use a mainnet key. Wallet signing happens in the visitor’s
own injected wallet (MetaMask etc.); the app holds no keys.

## Project layout

```
frontend/
  index.html            entry + metadata
  vercel.json           Vercel build/output/SPA rewrite
  .env.example          VITE_CONTRACT_ADDRESS (+ optional RPC override)
  src/
    main.tsx            React root
    App.tsx             dashboard, agreements, builders, verdict/appeal, tx log
    styles.css          premium dark UI (no CSS framework)
    lib/types.ts        types mirroring contract JSON records
    lib/chain.ts        genlayer-js (studionet) reads/writes + tx lifecycle
    lib/demo.ts         labelled demo sample data + config mirror
```
