// Wallet plumbing, mirroring the SkillProof connect pattern:
//  - a built-in (burner) wallet whose private key is generated/imported in the
//    browser and stored AES-GCM-encrypted (PBKDF2-SHA256) in localStorage,
//  - browser wallets discovered via EIP-6963 (plus legacy/vendor fallbacks),
//  - phone deep links into wallet apps when no injected wallet is detected.
// No key ever leaves the device; signing happens locally or in the wallet app.
import { createAccount, generatePrivateKey } from "genlayer-js";

const VAULT_KEY = "ve.wallet.v1";
export const INJECTED_ID_KEY = "ve.injectedWalletId";
const PBKDF2_ITERATIONS = 210000;

const b64 = (bytes) => {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (s) => {
  const t = atob(s);
  const u = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
  return u;
};

async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export function normalizePrivateKey(text) {
  const t = String(text || "").trim();
  const hex = t.startsWith("0x") || t.startsWith("0X") ? t.slice(2) : t;
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error("Enter a valid private key (0x followed by 64 hex characters).");
  const key = "0x" + hex.toLowerCase();
  try {
    createAccount(key); // rejects out-of-range scalars
  } catch {
    throw new Error("That private key is not a valid secp256k1 key.");
  }
  return key;
}

export const addressOf = (privateKey) => createAccount(privateKey).address;
export const newPrivateKey = () => generatePrivateKey();

async function saveVault(privateKey, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(privateKey));
  const vault = {
    address: addressOf(privateKey),
    salt: b64(salt),
    iv: b64(iv),
    ciphertext: b64(ciphertext),
    createdAt: new Date().toISOString(),
  };
  localStorage.setItem(VAULT_KEY, JSON.stringify(vault));
  return vault.address;
}

export async function createBurnerWallet(password) {
  const privateKey = newPrivateKey();
  const address = await saveVault(privateKey, password);
  return { address, privateKey };
}

export async function importBurnerWallet(text, password) {
  const privateKey = normalizePrivateKey(text);
  const address = await saveVault(privateKey, password);
  return { address, privateKey };
}

export function lockedBurnerAddress() {
  try {
    const raw = localStorage.getItem(VAULT_KEY);
    if (!raw) return null;
    const vault = JSON.parse(raw);
    return vault?.address || null;
  } catch {
    return null;
  }
}

export async function unlockBurnerWallet(password) {
  const raw = localStorage.getItem(VAULT_KEY);
  if (!raw) throw new Error("No built-in wallet on this device.");
  const vault = JSON.parse(raw);
  const key = await deriveKey(password, unb64(vault.salt));
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(vault.iv) }, key, unb64(vault.ciphertext));
  } catch {
    throw new Error("Wrong password — try again.");
  }
  const privateKey = new TextDecoder().decode(plain);
  return { address: addressOf(privateKey), privateKey };
}

export function forgetBurnerWallet() {
  try { localStorage.removeItem(VAULT_KEY); } catch { /* storage unavailable */ }
}

// ---- Browser (injected) wallets: EIP-6963 discovery + legacy fallbacks ----

function legacyName(p) {
  if (p.isRabby) return "Rabby";
  if (p.isBraveWallet) return "Brave Wallet";
  if (p.isCoinbaseWallet) return "Coinbase Wallet";
  if (p.isTrust || p.isTrustWallet) return "Trust Wallet";
  if (p.isOkxWallet || p.isOKExWallet) return "OKX Wallet";
  if (p.isPhantom) return "Phantom";
  if (p.isMetaMask) return "MetaMask";
  return "Browser wallet";
}

export function discoverInjectedWallets(timeoutMs = 300) {
  if (typeof window === "undefined") return Promise.resolve([]);
  return new Promise((resolve) => {
    const found = new Map();
    const onAnnounce = (event) => {
      const detail = event.detail;
      if (!detail?.info || !detail.provider) return;
      found.set(detail.info.rdns || detail.info.uuid, {
        id: detail.info.rdns || detail.info.uuid,
        name: detail.info.name,
        icon: detail.info.icon,
        provider: detail.provider,
      });
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    setTimeout(() => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      const seen = (provider) => [...found.values()].some((w) => w.provider === provider);
      const add = (id, name, provider) => {
        if (provider && typeof provider.request === "function" && !seen(provider)) {
          found.set(id, { id, name, provider });
        }
      };
      const eth = window.ethereum;
      (eth?.providers?.length ? eth.providers : eth ? [eth] : []).forEach((p, i) => add(`legacy-${i}`, legacyName(p), p));
      add("vendor-phantom", "Phantom", window.phantom?.ethereum);
      add("vendor-okx", "OKX Wallet", window.okxwallet);
      add("vendor-trust", "Trust Wallet", window.trustwallet);
      add("vendor-coinbase", "Coinbase Wallet", window.coinbaseWalletExtension);
      add("vendor-binance", "Binance Wallet", window.BinanceChain);
      resolve([...found.values()]);
    }, timeoutMs);
  });
}

// genlayer-js client.connect() (the MetaMask Snap handshake) always talks to
// window.ethereum, so temporarily point it at the chosen EIP-6963 provider.
export async function withProviderAsWindowEthereum(provider, fn) {
  if (!provider || typeof window === "undefined" || window.ethereum === provider) return fn();
  const descriptor = Object.getOwnPropertyDescriptor(window, "ethereum");
  if (descriptor && !descriptor.configurable && !descriptor.writable) return fn();
  try {
    Object.defineProperty(window, "ethereum", { configurable: true, writable: true, value: provider });
  } catch {
    return fn();
  }
  try {
    return await fn();
  } finally {
    try {
      if (descriptor) Object.defineProperty(window, "ethereum", descriptor);
      else delete window.ethereum;
    } catch { /* leave the swapped provider in place */ }
  }
}

export function walletDeepLinks() {
  if (typeof window === "undefined") return [];
  const url = window.location.href;
  const bare = url.replace(/^https?:\/\//, "");
  const encoded = encodeURIComponent(url);
  return [
    { name: "MetaMask", href: `https://metamask.app.link/dapp/${bare}` },
    { name: "Coinbase Wallet", href: `https://go.cb-w.com/dapp?cb_url=${encoded}` },
    { name: "Trust Wallet", href: `https://link.trustwallet.com/open_url?coin_id=60&url=${encoded}` },
  ];
}
