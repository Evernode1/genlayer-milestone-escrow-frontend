# VerdictEscrow (frontend)

React + Vite + `genlayer-js`. Covers every function of `contract/verdict_escrow.py`.

## Run

```
cd frontend
cp .env.example .env      # set VITE_CONTRACT_ADDRESS to your deployed contract
npm install
npm run dev
```

Open the printed URL and connect a wallet, then fund the account with GEN from the Studio faucet/accounts page. Three ways to connect (SkillProof pattern):

- **Create a built-in wallet** — a fresh key generated in the browser, stored AES-GCM-encrypted (PBKDF2) in `localStorage` under a password. Testnets only.
- **Import a private key** — an existing testnet key, encrypted the same way.
- **Browser wallet** — any EVM wallet discovered via EIP-6963; the app asks it to switch to GenLayer Studionet (chain 61999), adding the chain if needed. On a phone with no injected wallet, deep links open the page inside MetaMask / Coinbase / Trust.

A locked built-in wallet is restored on reload ("Unlock 0x…"); a browser wallet reconnects silently. The account pill opens an Account modal (address + copy, GEN balance, connected-with, show/copy private key for built-in wallets, lock / disconnect / forget).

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
  App.jsx              shell: data loading, tabs/hash routing, transaction runner, activity log
  genlayer.js          clients (reader / injected / private-key), wei helpers, read/write wrappers, chain switch
  wallet.js            built-in wallet vault (AES-GCM + PBKDF2), EIP-6963 discovery, wallet deep links
  useWallet.js         wallet state machine: none / burner-locked / burner-unlocked / injected
  format.js            status labels, date and address helpers
  main.jsx             entry point with an error boundary
  components/          Wallet, Rail, Home, Detail, Create, Stats, Reputation, Admin
```

## Features beyond the basics

- Shareable links: opening an agreement sets `#agreement-<id>`; pages are `#home`, `#agreements`, `#create`, `#stats`, `#reputation`, `#admin`.
- Role- and state-aware actions: every milestone action appears only in the states where the contract allows it, with a hint naming the wallet that can perform it.
- Loading, empty and error states, paused banner, and a recent-activity list with transaction hashes.
- Error boundary so a rendering problem shows a reload screen instead of a blank page.
- SkillProof dark design system (deep `#0d0e14` panels, beacon violet `#a98bff`, mist text; Bricolage Grotesque / Instrument Sans / JetBrains Mono), keyboard focus styles, reduced-motion friendly.

## Safety in the UI

- Money is `BigInt` wei only. GEN text is parsed with a strict regex, never floats. Funding and appeal bonds send the exact base-unit amount the contract requires.
- Evidence URLs and rubric weights are validated with the same rules as the contract before any transaction.
- Buttons are disabled while a transaction is pending, and every action shows a plain success or error message.
- Contract-side rules (roles, states, deadlines, bonds) are enforced on-chain; the UI only mirrors them.

## Notes

- The client uses the chain definition from `genlayer-js/chains` with no custom RPC endpoint override; `VITE_GENLAYER_NETWORK` selects studionet (default), localnet, or testnetAsimov.
- Read results can come back as `Map`/`bigint` (or, defensively, a JSON string); `plain()` in `src/genlayer.js` normalises them.
