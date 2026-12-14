import { useCallback, useEffect, useRef, useState } from "react";
import {
  CHAIN_ID, clientForInjected, clientForPrivateKey, ensureChain, errText, getBalanceWei, providerChainId,
} from "./genlayer.js";
import {
  INJECTED_ID_KEY, createBurnerWallet, discoverInjectedWallets, forgetBurnerWallet,
  importBurnerWallet, lockedBurnerAddress, unlockBurnerWallet,
} from "./wallet.js";

// Wallet state machine (SkillProof pattern):
//   none -> burner-unlocked (create / import), burner-locked (reload / lock)
//   none -> injected (browser wallet, auto-reconnected on reload)
// The private key of an unlocked built-in wallet lives only in memory here.
export default function useWallet() {
  const [mode, setMode] = useState("none"); // none | burner-locked | burner-unlocked | injected
  const [account, setAccount] = useState(null);
  const [client, setClient] = useState(null);
  const [lockedAddress, setLockedAddress] = useState(null);
  const [privateKey, setPrivateKey] = useState(null);
  const [provider, setProvider] = useState(null);
  const [walletName, setWalletName] = useState(null);
  const [chainId, setChainId] = useState(null);
  const [balanceWei, setBalanceWei] = useState(null);
  const [injectedWallets, setInjectedWallets] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const booted = useRef(false);

  const refreshInjectedWallets = useCallback(async () => {
    const wallets = await discoverInjectedWallets();
    setInjectedWallets(wallets);
    return wallets;
  }, []);

  const refreshBalance = useCallback(async (address = account) => {
    if (!address) return setBalanceWei(null);
    try { setBalanceWei(await getBalanceWei(address)); } catch { setBalanceWei(null); }
  }, [account]);

  useEffect(() => { if (account) refreshBalance(account); }, [account, refreshBalance]);

  const toLockedOrNone = useCallback(() => {
    const locked = lockedBurnerAddress();
    setAccount(null); setClient(null); setPrivateKey(null);
    setProvider(null); setWalletName(null); setChainId(null); setBalanceWei(null);
    setLockedAddress(locked);
    setMode(locked ? "burner-locked" : "none");
  }, []);

  // On reload: restore a locked built-in wallet, and silently reconnect the
  // browser wallet used last time (eth_accounts never prompts).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const wallets = await refreshInjectedWallets();
      if (cancelled || booted.current) return;
      booted.current = true;
      toLockedOrNone();
      let savedId = null;
      try { savedId = localStorage.getItem(INJECTED_ID_KEY); } catch { /* ignore */ }
      const saved = savedId && wallets.find((w) => w.id === savedId);
      if (!saved) return;
      try {
        const accounts = await saved.provider.request({ method: "eth_accounts" });
        if (cancelled || !accounts?.[0]) return;
        setAccount(accounts[0]);
        setProvider(saved.provider);
        setWalletName(saved.name);
        setChainId(await providerChainId(saved.provider));
        setClient(await clientForInjected(saved.provider, accounts[0]));
        setMode("injected");
      } catch { /* stay locked / disconnected */ }
    })();
    return () => { cancelled = true; };
  }, [refreshInjectedWallets, toLockedOrNone]);

  // Account / chain changes from the connected browser wallet.
  useEffect(() => {
    if (mode !== "injected" || !provider?.on) return;
    const onAccounts = async (accounts) => {
      const next = accounts?.[0];
      if (!next) return toLockedOrNone();
      setAccount(next);
      setClient(await clientForInjected(provider, next));
    };
    const onChain = (id) => {
      const n = typeof id === "number" ? id : parseInt(String(id), String(id).startsWith("0x") ? 16 : 10);
      setChainId(Number.isFinite(n) ? n : null);
    };
    provider.on("accountsChanged", onAccounts);
    provider.on("chainChanged", onChain);
    return () => {
      provider.removeListener?.("accountsChanged", onAccounts);
      provider.removeListener?.("chainChanged", onChain);
    };
  }, [mode, provider, toLockedOrNone]);

  const run = useCallback(async (fn) => {
    setBusy(true); setError(null);
    try { return await fn(); }
    catch (e) { setError(errText(e)); throw e; }
    finally { setBusy(false); }
  }, []);

  const adoptBurner = useCallback(({ address, privateKey: key }) => {
    setAccount(address);
    setPrivateKey(key);
    setClient(clientForPrivateKey(key));
    setProvider(null); setWalletName(null); setChainId(null);
    setLockedAddress(address);
    setMode("burner-unlocked");
  }, []);

  const create = useCallback((password, repeat) => run(async () => {
    if (password.length < 6) throw new Error("Password must be at least 6 characters.");
    if (password !== repeat) throw new Error("Passwords do not match.");
    adoptBurner(await createBurnerWallet(password));
  }), [run, adoptBurner]);

  const importKey = useCallback((keyText, password) => run(async () => {
    if (password.length < 6) throw new Error("Password must be at least 6 characters.");
    adoptBurner(await importBurnerWallet(keyText, password));
  }), [run, adoptBurner]);

  const unlock = useCallback((password) => run(async () => {
    adoptBurner(await unlockBurnerWallet(password));
  }), [run, adoptBurner]);

  const lock = useCallback(() => { setError(null); toLockedOrNone(); }, [toLockedOrNone]);

  const forget = useCallback(() => {
    forgetBurnerWallet();
    setError(null);
    toLockedOrNone();
  }, [toLockedOrNone]);

  const connectInjected = useCallback((walletId) => run(async () => {
    const wallets = injectedWallets.length ? injectedWallets : await refreshInjectedWallets();
    const chosen = walletId ? wallets.find((w) => w.id === walletId) : wallets[0];
    if (!chosen) throw new Error("No browser wallet detected. Install one, or create a built-in wallet.");
    const accounts = await chosen.provider.request({ method: "eth_requestAccounts" });
    if (!accounts?.[0]) throw new Error("The wallet returned no account.");
    await ensureChain(chosen.provider);
    setAccount(accounts[0]);
    setPrivateKey(null);
    setProvider(chosen.provider);
    setWalletName(chosen.name);
    setChainId(await providerChainId(chosen.provider));
    setClient(await clientForInjected(chosen.provider, accounts[0]));
    setMode("injected");
    try { localStorage.setItem(INJECTED_ID_KEY, chosen.id); } catch { /* ignore */ }
  }), [run, injectedWallets, refreshInjectedWallets]);

  const disconnectInjected = useCallback(() => {
    try { localStorage.removeItem(INJECTED_ID_KEY); } catch { /* ignore */ }
    setError(null);
    toLockedOrNone();
  }, [toLockedOrNone]);

  return {
    mode, account, client, lockedAddress, provider, walletName, chainId,
    balanceWei, injectedWallets, busy, error,
    wrongNetwork: mode === "injected" && chainId !== null && chainId !== CHAIN_ID,
    exportPrivateKey: () => privateKey,
    refreshInjectedWallets, refreshBalance,
    create, importKey, unlock, lock, forget, connectInjected, disconnectInjected,
    clearError: () => setError(null),
  };
}
