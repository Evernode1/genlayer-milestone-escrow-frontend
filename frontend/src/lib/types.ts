/** Mirrors contract/verdict_escrow.py records exactly (see README.md).
 *  Amounts on-chain are base-unit decimal strings; *_gen fields are UI-derived. */

export interface RubricCriterion {
  name: string;
  description: string;
  weight: number; // integer %, rubric sums to exactly 100
}

export type MilestoneStatus =
  | 'draft' | 'funded' | 'submitted' | 'judged' | 'appealed'
  | 'final_judged' | 'settled' | 'cancelled';

export interface Milestone {
  id: number;
  agreement_id: number;
  title: string;
  spec: string;
  amount: string;          // base units (decimal string)
  amount_gen: number;      // derived for display
  rubric: RubricCriterion[];
  status: MilestoneStatus | string;
  evidence_urls: string[];
  evidence_source_kinds: string[]; // 'authoritative' | 'general' per URL
  evidence_note: string;
  evidence_version: number;
  scores: number[];        // per-criterion, index-aligned with rubric
  score: number;           // weighted total, -1 before judging
  tier: string;            // rejected|partial|accepted|excellent, '' before
  reason: string;
  judged_at: number;       // epoch seconds, 0 before
  appeal_deadline: number; // epoch seconds, 0 before
  client_accepted: boolean;
  freelancer_accepted: boolean;
  appealed: boolean;
  appellant: string;
  appeal_reason: string;
  appeal_bond: string;     // base units
  pre_appeal_score: number;
  appeal_succeeded: boolean;
  paid: string;            // base units
  refunded: string;        // base units
  created_at: number;
}

export interface Agreement {
  id: number;
  client: string;
  freelancer: string;
  title: string;
  description: string;
  status: string; // open | active | completed | cancelled
  milestone_ids: number[];
  created_at: number;
  milestones: Milestone[]; // joined client-side via get_agreement_milestones
}

export interface PlatformStats {
  owner: string;
  paused: boolean;
  agreements: number;
  milestones: number;
  settled: number;
  appeals: number;
  total_escrowed: string;
  total_paid: string;
  total_refunded: string;
  total_bonds_forfeited: string;
}

export interface ContractConfig {
  appeal_window_seconds: number;
  appeal_bond_bps: number;
  appeal_min_improvement: number;
  score_tolerance: number;
  criterion_tolerance: number;
  max_criteria: number;
  max_milestones_per_agreement: number;
  max_evidence_urls: number;
  max_milestone_amount: string;
  tiers: Record<string, string>;
  lifecycle: string[];
}

export interface Reputation {
  party: string;
  as_freelancer: {
    settled: number; score_points: number; average_score: number;
    excellent: number; accepted: number; partial: number; rejected: number;
    earned: string; appeals_won: number; appeals_lost: number;
  };
  as_client: {
    settled: number; funded: string; refunded: string;
    appeals_won: number; appeals_lost: number;
  };
}

export interface PayoutPreview {
  amount: string; score: number; tier: string;
  pay: string; refund: string; appeal_bond: string;
}

export type TxStage = 'signing' | 'submitted' | 'accepted' | 'finalized' | 'failed' | 'demo';

export interface TxRecord {
  id: string;
  label: string; // e.g. "judge(milestone 3)"
  stage: TxStage;
  hash?: string;
  detail?: string;
  at: string;
  demo: boolean;
}

export interface MilestoneInput {
  title: string;
  spec: string;
  amount_gen: string;
  rubric: RubricCriterion[];
}

export interface CreateAgreementInput {
  freelancer: string;
  title: string;
  description: string;
  milestones: MilestoneInput[];
}
