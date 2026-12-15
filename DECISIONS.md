# VerdictEscrow — design decisions

Why the contract is shaped the way it is, what was rejected, and where the
honest trade-offs sit. Companion to `README.md` (the what); this is the why.

## 1. Weighted rubric locked before funding, not a single score

**Decision.** Each milestone carries 1–8 criteria with integer weights
summing to exactly 100, fixed in `add_milestone` before any money moves.
Validators score each criterion 0–100; the **contract** computes the
weighted total (round half-up) and the payout tier.

**Rejected.** One free-text spec + one 0–100 LLM score (unauditable: neither
party can price the risk, and a single number hides *which* requirement
failed); trusting LLM arithmetic for the total (validators re-derive it
from the criterion scores instead).

**Trade-off.** Writing a rubric takes more effort than writing a sentence.
That effort is the product: it is what makes the verdict checkable.

## 2. Proportional payout, tiers only for reputation and equivalence

**Decision.** `pay = amount * score // 100`; the remainder (including
integer-division dust) refunds to the client. Tiers (`rejected` /
`partial` / `accepted` / `excellent`) never change the amount — they exist
so consensus cannot straddle a tier boundary and reputation stays legible.

**Rejected.** All-or-nothing payout at a pass threshold (a 69 vs 70 cliff
invites disputes and boundary gaming); tier-stepped payouts (same cliff
problem, five times).

## 3. Tier-aware multi-criterion equivalence

**Decision.** A validator accepts the leader only if weighted totals differ
by ≤ 10 points, both totals are in the same tier, **and** every criterion
differs by ≤ 25 points — so disagreement on one criterion cannot be hidden
by compensating disagreement on another. Free-text reasoning is stored for
humans and excluded from equivalence.

**Rejected.** Exact agreement (scores are judgement calls; exactness would
make consensus liveness depend on LLMs agreeing to the point); a single
total-only tolerance (lets materially different verdicts settle funds).

## 4. Live evidence fetch, classified hosts, no hard allowlist

**Decision.** `judge()` / `rejudge()` fetch every evidence URL live inside
the nondeterministic block via `gl.nondet.web.render`. Hosts are classified
`authoritative` vs `general`, stored on the milestone, and shown to the
jury as guidance. If no URL can be fetched at all, the verdict is a
deterministic zero ("unverifiable"), not an LLM opinion.

**Rejected.** A hard-coded source allowlist (a deployed product on its own
domain is equally primary but unrecognisable by hostname); party-supplied
hashes/summaries instead of live fetches (unverifiable claims). Parties who
want an allowlist agree one in the locked spec text, which the jury sees
verbatim — an enforceable, party-agreed allowlist without hard-coding one
industry's sources.

## 5. Bonded appeal, materiality threshold, same evidence

**Decision.** Funds do not move at `judge()`. For 3 days either party may
appeal once with a bond of exactly 5% of the milestone amount; a fresh jury
re-scores the same evidence with the grounds included as untrusted text.
The bond is refunded only if the score moves ≥ 5 points in the appellant's
favour, otherwise it is forfeited to the counterparty. Both parties calling
`accept_verdict()` waives the window, so a cooperative demo settles
immediately.

**Rejected.** No appeal (one jury, take it or leave it); free appeal
(griefing/delay at no cost); new evidence on appeal (turns appeal into a
late-submission channel and deadlines into suggestions).

## 6. No cancel after submission; permissionless judge/finalize

**Decision.** `cancel_milestone` / `cancel_agreement` exist only before
evidence submission. After submission there is deliberately no cancel path,
and anyone may call `judge()` / `rejudge()` / `finalize()` — delivered work
cannot be rug-pulled and neither party can be held hostage by the other's
silence.

## 7. Pause that cannot trap funds

**Decision.** The owner can pause new work only (`create_agreement`/`add_milestone`/`fund_milestone`/`submit_evidence`). `judge()`, `appeal()`, `rejudge()`, `accept_verdict()`, `finalize()` and cancels for existing milestones
keep working while paused — in particular, pausing after an appeal bond is posted cannot trap principal + bond — and the owner has no other power — no admin key
can release, redirect, or re-score funds.

## 8. Prompt-injection and SSRF guards

**Decision.** Fetched pages, spec, freelancer note, and appeal grounds are
wrapped in `BEGIN_UNTRUSTED… / END_UNTRUSTED…` delimiters with those markers
stripped from the content. Party-supplied text is length-bounded, stripped
of control characters, and screened for known injection phrasing before
storage. Evidence URLs must be public https, unique, credential-free, and
never localhost or a private/loopback/link-local IP literal.

**Trade-off.** A spec that legitimately discusses injection phrases (e.g.
building a prompt-injection filter) must rephrase. DNS rebinding and
render-service behaviour remain outside the contract's control.

## 9. JSON-string records, decimal-string amounts

**Decision.** Records are canonical JSON strings in flat
`TreeMap[u256, str]` / `TreeMap[Address, str]` maps — the most portable
storage shape across runners, human-readable in explorers, and directly
consumable by a frontend. Amounts inside JSON are decimal strings so
256-bit precision survives JSON numbers. `get_config()` and
`preview_payout()` exist so a frontend never hard-codes constants or
reimplements payout maths. Milestone amounts are capped at 10²⁷ base units
so payout/bond multiplications stay far inside `u256`.
