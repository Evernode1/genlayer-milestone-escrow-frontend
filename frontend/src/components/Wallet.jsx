import { useEffect, useState } from "react";
import { CHAIN_NAME, fromWei, short } from "../genlayer.js";
import { walletDeepLinks } from "../wallet.js";

// Header wallet button + modals, following the SkillProof connect pattern:
// choose (built-in / import / browser) -> create | import | unlock | account.

function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CopyButton({ value, label }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); }
    catch {
      const ta = document.createElement("textarea");
      ta.value = value; document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  return <button type="button" className="ghost small" onClick={copy}>{copied ? "Copied" : label}</button>;
}

const LockIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);
const WalletIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" /><path d="M3 5v14a2 2 0 0 0 2 2h16v-5" /><path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
  </svg>
);
const KeyIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="7.5" cy="15.5" r="4.5" /><path d="m11 12 9.5-9.5" /><path d="M15.5 7.5 19 11" />
  </svg>
);
const GlobeIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18" />
  </svg>
);

export default function Wallet({ wallet, isOwner }) {
  const [view, setView] = useState(null); // choose | create | import | unlock | account
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [keyText, setKeyText] = useState("");
  const [shownKey, setShownKey] = useState(null);
  const w = wallet;

  const close = () => {
    setView(null); setPassword(""); setRepeat(""); setKeyText(""); setShownKey(null);
    w.clearError();
  };
  const open = (v) => { w.clearError(); setView(v); };
  const done = (p) => p.then(close).catch(() => { /* error shown in modal */ });
  const err = w.error ? <p className="err" role="alert">{w.error}</p> : null;

  if (w.mode === "none") {
    return (
      <>
        <button type="button" onClick={() => open("choose")}><WalletIcon /> Connect wallet</button>
        {view === "choose" && (
          <Modal title="Connect a wallet" onClose={close}>
            <div className="stack">
              <button type="button" className="option" onClick={() => open("create")}>
                <WalletIcon />
                <span>
                  <span className="option-title">Create a built-in wallet</span>
                  <span className="option-sub">A fresh address, encrypted with a password on this device.</span>
                </span>
              </button>
              <button type="button" className="option" onClick={() => open("import")}>
                <KeyIcon />
                <span>
                  <span className="option-title">Import a private key</span>
                  <span className="option-sub">Use a testnet key you already have.</span>
                </span>
              </button>
              <div className="option-box">
                <div className="option-head"><GlobeIcon /><span className="option-title">Browser wallet</span></div>
                <p className="option-sub">Works with any EVM wallet. The app will ask it to switch to {CHAIN_NAME}.</p>
                {w.injectedWallets.length === 0 ? (
                  <>
                    <button type="button" className="ghost wide" disabled={w.busy}
                      onClick={() => w.refreshInjectedWallets()}>
                      Detect wallets
                    </button>
                    <div className="deeplinks">
                      <p className="option-sub">On a phone? Open this page inside your wallet app:</p>
                      <div className="chip-row">
                        {walletDeepLinks().map((l) => (
                          <a key={l.name} className="chip-link" href={l.href}>{l.name}</a>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="stack tight">
                    {w.injectedWallets.map((iw) => (
                      <button key={iw.id} type="button" className="option slim" disabled={w.busy}
                        onClick={() => done(w.connectInjected(iw.id))}>
                        {iw.icon
                          ? <img className="wallet-icon" src={iw.icon} alt="" />
                          : <GlobeIcon />}
                        <span className="option-title">{iw.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {err}
            </div>
          </Modal>
        )}
        {view === "create" && (
          <Modal title="Create a built-in wallet" onClose={close}>
            <form className="stack plain" onSubmit={(e) => { e.preventDefault(); done(w.create(password, repeat)); }}>
              <p className="hint">The key is generated in this browser and stored encrypted with your password. Use it for testnets only.</p>
              <label>Password (6+ characters)
                <input type="password" value={password} autoComplete="new-password"
                  onChange={(e) => setPassword(e.target.value)} />
              </label>
              <label>Repeat password
                <input type="password" value={repeat} autoComplete="new-password"
                  onChange={(e) => setRepeat(e.target.value)} />
              </label>
              {err}
              <button disabled={w.busy || !password}>{w.busy ? "Creating…" : "Create wallet"}</button>
            </form>
          </Modal>
        )}
        {view === "import" && (
          <Modal title="Import a private key" onClose={close}>
            <form className="stack plain" onSubmit={(e) => { e.preventDefault(); done(w.importKey(keyText, password)); }}>
              <label>Private key
                <input className="mono" type="password" value={keyText} placeholder="0x…" autoComplete="off"
                  onChange={(e) => setKeyText(e.target.value)} />
              </label>
              <label>Password to encrypt it (6+ characters)
                <input type="password" value={password} autoComplete="new-password"
                  onChange={(e) => setPassword(e.target.value)} />
              </label>
              <p className="hint">The key is encrypted with your password on this device. Use it for testnets only.</p>
              {err}
              <button disabled={w.busy || !keyText || !password}>{w.busy ? "Importing…" : "Import wallet"}</button>
            </form>
          </Modal>
        )}
      </>
    );
  }

  if (w.mode === "burner-locked") {
    return (
      <>
        <button type="button" className="ghost" onClick={() => open("unlock")}>
          <LockIcon /> Unlock {short(w.lockedAddress)}
        </button>
        {view === "unlock" && (
          <Modal title="Unlock your wallet" onClose={close}>
            <form className="stack plain" onSubmit={(e) => { e.preventDefault(); done(w.unlock(password)); }}>
              <label>Password
                <input type="password" value={password} autoComplete="current-password"
                  onChange={(e) => setPassword(e.target.value)} />
              </label>
              {err}
              <div className="row tight">
                <button disabled={w.busy || !password}>{w.busy ? "Unlocking…" : "Unlock"}</button>
                <button type="button" className="ghost"
                  onClick={() => {
                    if (window.confirm("Forget this wallet? The encrypted key is removed from this device. Without the private key saved elsewhere, its funds are lost."))
                      { w.forget(); close(); }
                  }}>
                  Forget this wallet
                </button>
              </div>
            </form>
          </Modal>
        )}
      </>
    );
  }

  // Connected: burner-unlocked or injected.
  const burner = w.mode === "burner-unlocked";
  return (
    <>
      <button type="button" className="ghost pill-btn" onClick={() => { open("account"); w.refreshBalance(); }}>
        <span className="mono">{short(w.account)}</span>
        {isOwner && <span className="owner-tag">owner</span>}
        {w.wrongNetwork && <span className="dot-warn" title={`Wrong network — switch to ${CHAIN_NAME}`}>•</span>}
      </button>
      {view === "account" && w.account && (
        <Modal title="Account" onClose={close}>
          <div className="stack">
            <div>
              <p className="field-label">Address</p>
              <p className="mono break">{w.account}</p>
              <CopyButton value={w.account} label="Copy address" />
            </div>
            <div>
              <p className="field-label">Balance</p>
              <p className="balance">{w.balanceWei === null ? "—" : fromWei(w.balanceWei.toString())} GEN</p>
              <p className="hint">Writes cost a little GEN for gas. Keep some in this account.</p>
            </div>
            <div>
              <p className="field-label">Connected with</p>
              <p>{burner ? "Built-in wallet" : (w.walletName || "Browser wallet")}</p>
              {w.wrongNetwork && <p className="err">Wrong network — switch your wallet to {CHAIN_NAME}.</p>}
            </div>
            {burner && (
              <div className="modal-section">
                {shownKey ? (
                  <>
                    <p className="field-label">Private key (keep it secret)</p>
                    <p className="mono break key-box">{shownKey}</p>
                    <CopyButton value={shownKey} label="Copy key" />
                  </>
                ) : (
                  <button type="button" className="ghost" onClick={() => setShownKey(w.exportPrivateKey())}>
                    Show private key
                  </button>
                )}
              </div>
            )}
            <div className="row tight modal-section">
              {burner && (
                <button type="button" className="ghost" onClick={() => { w.lock(); close(); }}>
                  <LockIcon /> Lock
                </button>
              )}
              {!burner && (
                <button type="button" className="ghost" onClick={() => { w.disconnectInjected(); close(); }}>
                  Disconnect
                </button>
              )}
              {burner && (
                <button type="button" className="danger"
                  onClick={() => {
                    if (window.confirm("Forget this device's wallet? The encrypted key is removed from this device. Without the private key saved elsewhere, its funds are lost."))
                      { w.forget(); close(); }
                  }}>
                  Forget this device's wallet
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
