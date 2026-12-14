import type { Agreement, ContractConfig, Milestone, PlatformStats, Reputation } from './types';

/**
 * DEMO MODE sample data (VITE_CONTRACT_ADDRESS unset). Shaped exactly like
 * contract records, but NOT read from any chain. Every surface rendering
 * this is labelled "Demo" in the UI; demo actions mutate local state only
 * and never produce a transaction hash.
 */
const gen = (n: number) => (BigInt(Math.round(n * 1000)) * 10n ** 15n).toString();
const now = Math.floor(Date.now() / 1000);
const DAY = 86400;

const base = (m: Partial<Milestone> & Pick<Milestone, 'id' | 'agreement_id' | 'title' | 'spec' | 'rubric' | 'status'> & { amount_gen: number }): Milestone => ({
  amount: gen(m.amount_gen),
  evidence_urls: [], evidence_source_kinds: [], evidence_note: '', evidence_version: 0,
  scores: [], score: -1, tier: '', reason: '', judged_at: 0, appeal_deadline: 0,
  client_accepted: false, freelancer_accepted: false, appealed: false, appellant: '',
  appeal_reason: '', appeal_bond: '0', pre_appeal_score: -1, appeal_succeeded: false,
  paid: '0', refunded: '0', created_at: now - 9 * DAY,
  ...m,
});

export const DEMO_CLIENT = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
export const DEMO_FREELANCER = '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD';

export const DEMO_AGREEMENTS: Agreement[] = [
  {
    id: 1, client: DEMO_CLIENT, freelancer: DEMO_FREELANCER,
    title: 'Landing page + waitlist for a dev-tools launch',
    description: 'Responsive marketing site with a working waitlist. Evidence must include the merged PR on github.com and the deployed preview URL; screenshots alone do not count.',
    status: 'active', milestone_ids: [1, 2, 3], created_at: now - 9 * DAY,
    milestones: [
      base({
        id: 1, agreement_id: 1, title: 'Design + static build', amount_gen: 400, status: 'settled',
        spec: 'Hero, features, pricing and FAQ sections built responsively and deployed to a public preview URL. Copy exactly as supplied in the brief. Lighthouse mobile performance at least 90, no console errors.',
        rubric: [
          { name: 'Spec completeness', description: 'Every section from the brief present and functional', weight: 40 },
          { name: 'Quality & polish', description: 'Responsive, accessible, no visual defects at mobile/desktop widths', weight: 35 },
          { name: 'Performance', description: 'Lighthouse ≥ 90 mobile, zero console errors', weight: 25 },
        ],
        evidence_urls: ['https://github.com/example/landing/pull/7', 'https://example.com/preview'],
        evidence_source_kinds: ['authoritative', 'general'],
        evidence_note: 'Merged PR #7 and live preview. Lighthouse report in repo README.',
        evidence_version: 1, scores: [92, 76, 88], score: 85, tier: 'accepted',
        reason: 'All sections live and copy-accurate; pricing toggle animation missing and one FAQ item truncates on mobile.',
        judged_at: now - 6 * DAY, appeal_deadline: now - 3 * DAY,
        client_accepted: true, freelancer_accepted: true,
        paid: gen(340), refunded: gen(60),
      }),
      base({
        id: 2, agreement_id: 1, title: 'Waitlist integration + analytics', amount_gen: 500, status: 'judged',
        spec: 'Waitlist form posts to the supplied endpoint with double opt-in email, success/error states, and three analytics events (view, submit, confirm) visible in the dashboard.',
        rubric: [
          { name: 'Functionality', description: 'Form posts, double opt-in email arrives, states handled', weight: 55 },
          { name: 'Analytics', description: 'All three events fire and are visible in the dashboard', weight: 30 },
          { name: 'Error handling', description: 'Invalid email and endpoint failure show clear errors', weight: 15 },
        ],
        evidence_urls: ['https://github.com/example/landing/pull/12', 'https://example.com/preview/waitlist'],
        evidence_source_kinds: ['authoritative', 'general'],
        evidence_note: 'PR #12 implements endpoint POST, double opt-in and the three events. Test signup demo+1@example.com.',
        evidence_version: 2, scores: [88, 64, 80], score: 80, tier: 'accepted',
        reason: 'Signup and confirmation verified live; the confirm analytics event is missing from the dashboard evidence.',
        judged_at: now - 5 * 3600, appeal_deadline: now + 3 * DAY - 5 * 3600,
        client_accepted: true, freelancer_accepted: false,
      }),
      base({
        id: 3, agreement_id: 1, title: 'SEO + launch checklist', amount_gen: 250, status: 'draft',
        spec: 'Meta/OG tags on every page, sitemap.xml and robots.txt served, social preview verified, launch checklist doc completed.',
        rubric: [
          { name: 'SEO metadata', description: 'Meta/OG correct on every page, previews render', weight: 60 },
          { name: 'Crawl files', description: 'sitemap.xml and robots.txt served and valid', weight: 40 },
        ],
      }),
    ],
  },
  {
    id: 2, client: DEMO_CLIENT, freelancer: '0xB0c4aF3a189F4C1c86cb8a9C0c7a5F3d2E1a9b08',
    title: 'Urdu drama script — Episode 2 polish pass',
    description: 'Polish Episode 2 dialogue for broadcast, preserving every plot beat and character voice. Deliverable is a public document link in the supplied screenplay format.',
    status: 'active', milestone_ids: [4], created_at: now - 4 * DAY,
    milestones: [
      base({
        id: 4, agreement_id: 2, title: 'Polished Episode 2 draft', amount_gen: 300, status: 'submitted',
        spec: 'Fix every continuity error in the notes without adding or cutting plot beats. Character voices preserved. Supplied screenplay format; table-read runtime 9:30–10:30.',
        rubric: [
          { name: 'Continuity fixes', description: 'All listed errors resolved, no new contradictions', weight: 45 },
          { name: 'Voice & dialogue', description: 'Voices preserved, dialogue natural, no beats cut/added', weight: 35 },
          { name: 'Format & runtime', description: 'Supplied format followed; runtime 9:30–10:30', weight: 20 },
        ],
        evidence_urls: ['https://docs.google.com/document/d/example-episode-2'],
        evidence_source_kinds: ['authoritative'],
        evidence_note: 'Polished draft; continuity fixes highlighted with comments for review.',
        evidence_version: 1,
      }),
    ],
  },
  {
    id: 3, client: '0x9f18ef7f6f7b7823785deAe710E4ac303e525ddb', freelancer: DEMO_FREELANCER,
    title: 'Nightly ETL pipeline + freshness dashboard',
    description: 'Idempotent nightly ETL from the public API into Postgres, with retry/backoff, freshness dashboard and a runbook. Evidence: merged PRs and the public dashboard.',
    status: 'open', milestone_ids: [5, 6], created_at: now - DAY,
    milestones: [
      base({
        id: 5, agreement_id: 3, title: 'ETL job + schema', amount_gen: 800, status: 'draft',
        spec: 'Nightly load with idempotent upserts, full pagination handling, retry with backoff, and tests proving a re-run changes zero rows.',
        rubric: [
          { name: 'Correctness', description: 'Idempotent loads, row counts match source, pagination handled', weight: 60 },
          { name: 'Reliability', description: 'Retries with backoff, failures alert, re-run is a no-op', weight: 40 },
        ],
      }),
      base({
        id: 6, agreement_id: 3, title: 'Dashboard + runbook', amount_gen: 700, status: 'draft',
        spec: 'Dashboard shows data freshness, row counts and last-run status; runbook covers reruns, backfills and common failures.',
        rubric: [
          { name: 'Dashboard', description: 'Freshness, counts and status accurate and public', weight: 55 },
          { name: 'Runbook', description: 'Reruns, backfills and failures documented step-by-step', weight: 45 },
        ],
      }),
    ],
  },
];

export function demoStats(list: Agreement[]): PlatformStats {
  const ms = list.flatMap((a) => a.milestones);
  const sum = (xs: string[]) => xs.reduce((s, x) => s + BigInt(x || '0'), 0n).toString();
  return {
    owner: DEMO_CLIENT, paused: false,
    agreements: list.length, milestones: ms.length,
    settled: ms.filter((m) => m.status === 'settled').length,
    appeals: ms.filter((m) => m.appealed).length,
    total_escrowed: sum(ms.filter((m) => !['draft', 'cancelled'].includes(m.status)).map((m) => m.amount)),
    total_paid: sum(ms.map((m) => m.paid)),
    total_refunded: sum(ms.map((m) => m.refunded)),
    total_bonds_forfeited: '0',
  };
}

/** Mirrors get_config() constants, for demo mode only. */
export const DEMO_CONFIG: ContractConfig = {
  appeal_window_seconds: 259200, appeal_bond_bps: 500, appeal_min_improvement: 5,
  score_tolerance: 10, criterion_tolerance: 25, max_criteria: 8,
  max_milestones_per_agreement: 20, max_evidence_urls: 5,
  max_milestone_amount: '1000000000000000000000000000',
  tiers: { rejected: '0-39', partial: '40-69', accepted: '70-89', excellent: '90-100' },
  lifecycle: ['create_agreement', 'add_milestone', 'fund_milestone', 'submit_evidence', 'judge', 'accept_verdict|appeal', 'rejudge (if appealed)', 'finalize'],
};

export const demoReputation = (party: string): Reputation => ({
  party,
  as_freelancer: { settled: 1, score_points: 85, average_score: 85, excellent: 0, accepted: 1, partial: 0, rejected: 0, earned: gen(340), appeals_won: 0, appeals_lost: 0 },
  as_client: { settled: 1, funded: gen(400), refunded: gen(60), appeals_won: 0, appeals_lost: 0 },
});
