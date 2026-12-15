import { createAccount, createClient } from "genlayer-js";
import { studionet, localnet, testnetAsimov } from "genlayer-js/chains";
import { TransactionStatus } from "genlayer-js/types";
import { withProviderAsWindowEthereum } from "./wallet.js";

// Current Studionet deployment (pause-fix redeploy, 2026-12-15): judge/
// appeal/rejudge stay callable for existing milestones while paused.
// VITE_CONTRACT_ADDRESS may override, except the deprecated pre-fix
// deployment below, which is migrated to the current address so a stale
// Vercel env var cannot point the live app at the old contract.
const DEFAULT_ADDRESS = "0x835611B0332E316E9892b3C0b85dbE2bBA380142";
const DEPRECATED_ADDRESS = "0x96E7046Cb75612a94444Ab3765254a3FC90C790B";
const envAddress = import.meta.env.VITE_CONTRACT_ADDRESS || "";
export const ADDRESS =
  envAddress && envAddress.toLowerCase() !== DEPRECATED_ADDRESS.toLowerCase()
    ? envAddress
    : DEFAULT_ADDRESS;
const NET = import.meta.env.VITE_GENLAYER_NETWORK || "studionet";
export const NETWORK = NET;
const baseChain = { studionet, localnet, testnetAsimov }[NET] || studionet;
// Studionet JSON-RPC (same endpoint SkillProof uses). Browsers on some
// networks/ad-blockers cannot reach studio.genlayer.com directly
// ("An unknown RPC error occurred" / "Failed to fetch"), so the app talks
// to a same-origin Vercel proxy (/api/rpc) first and falls back to the
// direct endpoint. The proxy forwards to DIRECT_RPC server-side.
export const DIRECT_RPC = baseChain.rpcUrls.default.http[0];
export const PROXY_RPC =
  typeof window !== "undefined" && NET === "studionet"
    ? window.location.origin + "/api/rpc"
    : DIRECT_RPC;
// Clone the chain per client: genlayer-js mutates chain.rpcUrls when an
// endpoint is set, and the imported chain object must stay pristine.
const chainFor = (endpoint) => ({
  ...baseChain,
  rpcUrls: { default: { http: [endpoint] } },
});
const chain = chainFor(PROXY_RPC);
const makeClient = (opts = {}) =>
  createClient({ chain: chainFor(PROXY_RPC), ...opts });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Run fn against the proxy client, retrying, then the direct endpoint.
async function withFallback(fn) {
  let lastErr;
  for (const endpoint of [PROXY_RPC, DIRECT_RPC]) {
    if (endpoint === DIRECT_RPC && PROXY_RPC === DIRECT_RPC) break;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await fn(createClient({ chain: chainFor(endpoint) }));
      } catch (e) {
        lastErr = e;
        await sleep(600 * (attempt + 1));
      }
    }
  }
  throw lastErr;
}
export const CHAIN_ID = chain.id; // 61999 on Studionet
export const CHAIN_NAME = NET === "studionet" ? "GenLayer Studionet" : chain.name;
const GEN = 10n ** 18n;

// Money is always BigInt wei, never floats.
export function toWei(text) {
  const t = String(text).trim();
  if (!/^\d+(\.\d{1,18})?$/.test(t)) throw new Error("Enter a GEN amount with up to 18 decimals");
  const [a, b = ""] = t.split(".");
  return BigInt(a) * GEN + BigInt(b.padEnd(18, "0"));
}
export function fromWei(w) {
  const v = BigInt(w || 0);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const f = (abs % GEN).toString().padStart(18, "0").replace(/0+$/, "").slice(0, 6);
  return (neg ? "-" : "") + (abs / GEN).toString() + (f ? "." + f : "");
}
// genlayer-js decodes dicts as Map and ints as bigint; normalise for React.
// Views return dict/list, but handle a JSON string defensively too.
export const plain = (x) => {
  if (typeof x === "string" && (x.startsWith("{") || x.startsWith("["))) {
    try { return plain(JSON.parse(x)); } catch { return x; }
  }
  return x instanceof Map ? Object.fromEntries([...x].map(([k, v]) => [k, plain(v)]))
    : Array.isArray(x) ? x.map(plain)
    : typeof x === "bigint" ? x.toString() : x;
};

export const read = async (functionName, args = []) =>
  plain(await withFallback((c) => c.readContract({ address: ADDRESS, functionName, args })));

export async function getBalanceWei(address) {
  if (!address) return null;
  return withFallback((c) => c.getBalance({ address }));
}

// Ask a browser wallet to switch to GenLayer Studionet (chain 61999),
// adding the chain first when the wallet does not know it yet.
export async function ensureChain(provider) {
  if (!provider || NET !== "studionet") return;
  const chainIdHex = "0x" + CHAIN_ID.toString(16); // 0xf22f
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] });
  } catch (e) {
    if (e?.code !== 4902) throw e; // user rejected, or wallet quirk
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: chainIdHex,
        chainName: "GenLayer Studionet",
        nativeCurrency: { name: "GEN", symbol: "GEN", decimals: 18 },
        rpcUrls: [DIRECT_RPC],
        blockExplorerUrls: [chain.blockExplorers?.default?.url].filter(Boolean),
      }],
    });
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] });
  }
}

export async function providerChainId(provider) {
  try {
    const id = await provider.request({ method: "eth_chainId" });
    const n = typeof id === "number" ? id : parseInt(String(id), String(id).startsWith("0x") ? 16 : 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

// Writes signed by a browser wallet: genlayer-js routes eth_* calls through
// the given EIP-1193 provider. client.connect() runs the MetaMask Snap
// handshake against window.ethereum, so swap in the chosen provider for it.
export async function clientForInjected(provider, account) {
  const client = makeClient({ account, provider });
  try {
    await withProviderAsWindowEthereum(provider, () => client.connect(NET));
  } catch { /* snap unavailable / non-MetaMask wallet: plain EVM signing still applies */ }
  return client;
}

// Writes signed locally by the built-in wallet's private key.
export function clientForPrivateKey(privateKey) {
  return makeClient({ account: createAccount(privateKey) });
}

export async function write(client, functionName, args = [], value = 0n) {
  // Studionet requires explicit transaction fees: a write without them
  // reverts ("fees are required on this chain"). Estimate with a message-fee
  // budget so payout/refund transfers inside finalize/cancel can settle.
  let est;
  try {
    est = await client.estimateTransactionFees({
      leaderTimeunitsAllocation: 600n,
      validatorTimeunitsAllocation: 600n,
      totalMessageFees: 10n ** 18n,
    });
  } catch {
    est = await client.estimateTransactionFees({
      leaderTimeunitsAllocation: 600n,
      validatorTimeunitsAllocation: 1200n,
      totalMessageFees: 10n ** 18n,
    });
  }
  const hash = await client.writeContract({
    address: ADDRESS, functionName, args, value,
    fees: { distribution: est.distribution, feeValue: est.feeValue },
  });
  const receipt = await client.waitForTransactionReceipt({
    hash, status: TransactionStatus.ACCEPTED, retries: 80, interval: 3000,
  });
  if (receipt?.txExecutionResultName && receipt.txExecutionResultName !== "FINISHED_WITH_RETURN") {
    throw new Error(functionName + " failed on-chain: " + receipt.txExecutionResultName);
  }
  return hash;
}

export const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "");
export const ZERO = "0x" + "0".repeat(40);
export const errText = (e) => String(e?.shortMessage || e?.message || e).slice(0, 240);
// Appeal bond: exactly 5% of the milestone, minimum 1 base unit (mirrors the contract).
export const appealBond = (amount) => {
  const bond = (BigInt(amount || 0) * 500n) / 10000n;
  return bond > 0n ? bond : 1n;
};
