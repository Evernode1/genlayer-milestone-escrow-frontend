import { createClient } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';
import { TransactionStatus } from 'genlayer-js/types';
import type {
  Agreement, ContractConfig, Milestone, MilestoneInput, PayoutPreview,
  PlatformStats, Reputation, TxStage,
} from './types';

/**
 * Live wiring to contract/verdict_escrow.py (VerdictEscrow, no constructor
 * args) on GenLayer Studionet via genlayer-js. Active only when
 * VITE_CONTRACT_ADDRESS is a valid address; otherwise the app runs in
 * clearly-labelled demo mode and this module performs no chain calls.
 */
export const CONTRACT_ADDRESS = (import.meta.env.VITE_CONTRACT_ADDRESS ?? '').trim();
export const IS_LIVE = /^0x[0-9a-fA-F]{40}$/.test(CONTRACT_ADDRESS);
const RPC_URL = (import.meta.env.VITE_GENLAYER_RPC_URL ?? '').trim();
type Addr = `0x${string}`;
const address = CONTRACT_ADDRESS as Addr;

function readClient() {
  return createClient({ chain: studionet, ...(RPC_URL ? { endpoint: RPC_URL } : {}) });
}
function writeClient(account: string) {
  return createClient({
    chain: studionet, account: account as Addr,
    provider: window.ethereum as never,
    ...(RPC_URL ? { endpoint: RPC_URL } : {}),
  });
}

export const STUDIONET_CHAIN_ID = 61999;
export interface WalletState { address: string; chainId: number; network: string; onStudionet: boolean }
const eth = () => {
  if (!window.ethereum) throw new Error('No browser wallet found. Install MetaMask (or another injected EVM wallet), then connect to sign Studionet transactions.');
  return window.ethereum;
};
export async function ensureStudionet(): Promise<void> {
  const provider = eth();
  const hexId = `0x${STUDIONET_CHAIN_ID.toString(16)}`;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hexId }] });
  } catch (e) {
    if ((e as { code?: number })?.code === 4902) {
      await provider.request({ method: 'wallet_addEthereumChain', params: [{
        chainId: hexId, chainName: 'GenLayer Studionet',
        nativeCurrency: { name: 'GEN Token', symbol: 'GEN', decimals: 18 },
        rpcUrls: ['https://studio.genlayer.com/api'],
        blockExplorerUrls: ['https://explorer-studio.genlayer.com'],
      }] });
    } else throw e;
  }
}
export async function getWalletState(): Promise<WalletState | null> {
  if (!window.ethereum) return null;
  const accounts = (await window.ethereum.request({ method: 'eth_accounts' })) as string[];
  if (!accounts?.length) return null;
  const chainHex = (await window.ethereum.request({ method: 'eth_chainId' })) as string;
  const chainId = parseInt(chainHex, 16);
  return { address: accounts[0], chainId, onStudionet: chainId === STUDIONET_CHAIN_ID,
    network: chainId === STUDIONET_CHAIN_ID ? 'GenLayer Studionet' : `Chain ${chainId}` };
}
export async function connectWallet(): Promise<string> {
  const provider = eth();
  const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
  if (!accounts?.length) throw new Error('Wallet returned no account.');
  await ensureStudionet();
  try { await writeClient(accounts[0]).connect('studionet'); } catch { /* SDK errors clearly at write time if chain is wrong */ }
  return accounts[0];
}
export async function disconnectWallet(): Promise<void> {
  try { await window.ethereum?.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }); }
  catch { /* some wallets do not support revoke; local disconnect still applies */ }
}
export function onWalletChange(cb: () => void): () => void {
  const provider = window.ethereum as unknown as { on?: (e: string, f: () => void) => void; removeListener?: (e: string, f: () => void) => void } | undefined;
  provider?.on?.('accountsChanged', cb); provider?.on?.('chainChanged', cb);
  return () => { provider?.removeListener?.('accountsChanged', cb); provider?.removeListener?.('chainChanged', cb); };
}

/* ---------------- amounts: GEN (UI) <-> base units (contract) -------- */
export function parseGen(amount: string): bigint {
  const s = amount.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`Invalid GEN amount: "${s}"`);
  const [whole, frac = ''] = s.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt((frac + '0'.repeat(18)).slice(0, 18));
}
export function weiToGen(wei: string | bigint): number {
  const v = typeof wei === 'bigint' ? wei : BigInt(wei || '0');
  return Number(v / 10n ** 12n) / 1e6; // micro-GEN precision, float-safe display
}
export function fmtWei(wei: string | bigint): string {
  const g = weiToGen(wei);
  return g.toLocaleString(undefined, { maximumFractionDigits: 6 });
}
export const fmtGen = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 6 });
/** Exact contract rule: bond = amount * 500 // 10000, minimum 1 base unit. */
export const appealBondWei = (amountWei: string): bigint => {
  const b = (BigInt(amountWei) * 500n) / 10000n;
  return b > 0n ? b : 1n;
};
export const shortAddr = (a: string) => (a && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a || '—');

/* ---------------- parsing contract JSON views ------------------------ */
const parseJson = <T,>(raw: unknown): T => {
  if (typeof raw === 'string') return JSON.parse(raw) as T;
  return raw as T;
};
type RawMilestone = Omit<Milestone, 'amount_gen'>;
const withGen = (m: RawMilestone): Milestone => ({ ...m, amount_gen: weiToGen(m.amount) });

export interface LiveState {
  agreements: Agreement[];
  stats: PlatformStats;
  config: ContractConfig;
}

/**
 * IDs are sequential from 1 (next_agreement_id starts at 1), and
 * get_platform_stats().agreements is the count — so enumerate 1..count,
 * joining each agreement with get_agreement_milestones(id).
 */
export async function fetchLiveState(): Promise<LiveState> {
  const client = readClient();
  const read = (functionName: string, args: (string | number | bigint)[] = []) =>
    client.readContract({ address, functionName, args });

  const stats = parseJson<PlatformStats>(await read('get_platform_stats'));
  const config = parseJson<ContractConfig>(await read('get_config'));
  const agreements: Agreement[] = [];
  for (let id = 1; id <= stats.agreements; id++) {
    const a = parseJson<Omit<Agreement, 'milestones'>>(await read('get_agreement', [id]));
    const ms = parseJson<RawMilestone[]>(await read('get_agreement_milestones', [id]));
    agreements.push({ ...a, milestones: ms.map(withGen) });
  }
  return { agreements, stats, config };
}

export async function fetchReputation(party: string): Promise<Reputation> {
  const raw = await readClient().readContract({ address, functionName: 'get_reputation', args: [party] });
  return parseJson<Reputation>(raw);
}

export async function fetchPayoutPreview(amountWei: string, score: number): Promise<PayoutPreview> {
  const raw = await readClient().readContract({
    address, functionName: 'preview_payout', args: [BigInt(amountWei), score],
  });
  return parseJson<PayoutPreview>(raw);
}

/* ---------------- writes: full tx lifecycle -------------------------- */
export type TxProgress = (stage: TxStage, hash?: string, detail?: string) => void;

async function write(
  account: string, functionName: string,
  args: (string | number | bigint)[], valueWei: bigint, onProgress: TxProgress,
): Promise<string> {
  const client = writeClient(account);
  onProgress('signing');
  const hash = (await client.writeContract({ address, functionName, args, value: valueWei })) as string;
  onProgress('submitted', hash);
  await client.waitForTransactionReceipt({
    hash: hash as `0x${string}` & { length: 66 }, status: TransactionStatus.ACCEPTED, retries: 90, interval: 4000,
  });
  onProgress('accepted', hash);
  try {
    await client.waitForTransactionReceipt({
      hash: hash as `0x${string}` & { length: 66 }, status: TransactionStatus.FINALIZED, retries: 45, interval: 4000,
    });
    onProgress('finalized', hash);
  } catch {
    onProgress('accepted', hash, 'Accepted by validators; finalization still pending. Displayed state is refreshed from chain.');
  }
  return hash;
}

const rubricJson = (m: MilestoneInput) =>
  JSON.stringify(m.rubric.map((r) => ({ name: r.name, description: r.description, weight: r.weight })));

export const chain = {
  createAgreement: (account: string, freelancer: string, title: string, description: string, p: TxProgress) =>
    write(account, 'create_agreement', [freelancer, title, description], 0n, p),
  addMilestone: (account: string, agreementId: number, m: MilestoneInput, p: TxProgress) =>
    write(account, 'add_milestone', [agreementId, m.title, m.spec, parseGen(m.amount_gen), rubricJson(m)], 0n, p),
  /** Payable: value must equal the milestone amount exactly. */
  fundMilestone: (account: string, milestone: Milestone, p: TxProgress) =>
    write(account, 'fund_milestone', [milestone.id], BigInt(milestone.amount), p),
  submitEvidence: (account: string, milestoneId: number, urls: string[], note: string, p: TxProgress) =>
    write(account, 'submit_evidence', [milestoneId, JSON.stringify(urls), note], 0n, p),
  judge: (account: string, milestoneId: number, p: TxProgress) =>
    write(account, 'judge', [milestoneId], 0n, p),
  acceptVerdict: (account: string, milestoneId: number, p: TxProgress) =>
    write(account, 'accept_verdict', [milestoneId], 0n, p),
  /** Payable: value must equal exactly 5% of the milestone amount. */
  appeal: (account: string, milestone: Milestone, reason: string, p: TxProgress) =>
    write(account, 'appeal', [milestone.id, reason], appealBondWei(milestone.amount), p),
  rejudge: (account: string, milestoneId: number, p: TxProgress) =>
    write(account, 'rejudge', [milestoneId], 0n, p),
  finalize: (account: string, milestoneId: number, p: TxProgress) =>
    write(account, 'finalize', [milestoneId], 0n, p),
  cancelMilestone: (account: string, milestoneId: number, p: TxProgress) =>
    write(account, 'cancel_milestone', [milestoneId], 0n, p),
  cancelAgreement: (account: string, agreementId: number, p: TxProgress) =>
    write(account, 'cancel_agreement', [agreementId], 0n, p),
  pause: (account: string, p: TxProgress) => write(account, 'pause', [], 0n, p),
  unpause: (account: string, p: TxProgress) => write(account, 'unpause', [], 0n, p),
};
