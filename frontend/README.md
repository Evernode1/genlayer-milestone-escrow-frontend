# VerdictEscrow (frontend)

React + Vite + `genlayer-js`. Covers every function of `contract/verdict_escrow.py`.

## Run

```
cd frontend
cp .env.example .env      # set VITE_CONTRACT_ADDRESS to your deployed contract
npm install
npm run dev
```

Open the printed URL, connect MetaMask (the app adds/switches to GenLayer Studionet, chain 61999), and fund the account with GEN from the Studio faucet/accounts page.

## What each screen does

| Screen | Contract calls |
|---|---|
| Home | `get_platform_stats` preview, how-it-works, verdict tiers |
| Agreements (filter chips, cards, progress rail) | `get_platform_stats`, then `get_agreement` + `get_agreement_milestones` for every agreement |
| Agreement detail | `cancel_agreement` (client, before any submission) |
| Milestone: fund / cancel | `fund_milestone` (payable, exact amount), `cancel_milestone` (either party, pre-submission) |
| Milestone: evidence | `submit_evidence` (1–5 https URLs as JSON + note, freelancer only) |
| Milestone: jury | `judge` (anyone), `accept_verdict` (party), `appeal` (payable, exact 5% bond + reason), `rejudge` (anyone), `finalize` (anyone, when unlocked) |
| Create | `create_agreement`, `add_milestone` (amount in GEN → BigInt wei, rubric builder with weights summing to 100) |
| Stats | `get_platform_stats`, `get_config`, `preview_payout` tool |
| Reputation | `get_reputation` lookup |
| Admin (owner only) | `pause`, `unpause` |

## Structure

```
frontend/src/
  App.jsx              shell: wallet, data loading, tabs/hash routing, transaction runner, activity log
  genlayer.js          client, wei helpers, read/write wrappers, Studionet switch helper, error text
  format.js            status labels, date and address helpers
  main.jsx             entry point with an error boundary
  components/          Rail, Home, Detail, Create, Stats, Reputation, Admin
```

## Features beyond the basics

- Shareable links: opening an agreement sets `#agreement-<id>`; pages are `#home`, `#agreements`, `#create`, `#stats`, `#reputation`, `#admin`.
- Role- and state-aware actions: every milestone action appears only in the states where the contract allows it, with a hint naming the wallet that can perform it.
- Loading, empty and error states, paused banner, and a recent-activity list with transaction hashes.
- Error boundary so a rendering problem shows a reload screen instead of a blank page.
- Light and dark themes, keyboard focus styles, reduced-motion friendly.

## Safety in the UI

- Money is `BigInt` wei only. GEN text is parsed with a strict regex, never floats. Funding and appeal bonds send the exact base-unit amount the contract requires.
- Evidence URLs and rubric weights are validated with the same rules as the contract before any transaction.
- Buttons are disabled while a transaction is pending, and every action shows a plain success or error message.
- Contract-side rules (roles, states, deadlines, bonds) are enforced on-chain; the UI only mirrors them.

## Notes

- The client uses the chain definition from `genlayer-js/chains` with no custom RPC endpoint override; `VITE_GENLAYER_NETWORK` selects studionet (default), localnet, or testnetAsimov.
- Read results can come back as `Map`/`bigint` (or, defensively, a JSON string); `plain()` in `src/genlayer.js` normalises them.
