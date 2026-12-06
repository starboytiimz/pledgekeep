"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { WatchWalletChanges } from "@stellar/freighter-api";
import { formatStake, parseId, parseStake, availableActions } from "../lib/pledgekeep";
import { type Action, type Pending, type PledgeRead, type Progress, configuration, encodeAction, NETWORK, PledgeClient, USDC_ID } from "../lib/soroban";
import { connectWallet, signWithFreighter, WalletDeclined } from "../lib/wallet";

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function appConfig() {
  try {
    const config = configuration();
    return { config, client: new PledgeClient(config), key: `pledgekeep-testnet-${config.contractId}` };
  } catch (error) {
    return { error: message(error) };
  }
}

export default function PledgeKeep() {
  const [{ config, client, key, error: configError }] = useState(appConfig);
  const [wallet, setWallet] = useState("");
  const activeWallet = useRef("");
  const [ids, setIds] = useState<bigint[]>();
  const [review, setReview] = useState<Extract<Action, { method: "create_pledge" }>>();
  const [lookup, setLookup] = useState("");
  const [view, setView] = useState<PledgeRead>();
  const [pending, setPending] = useState<Pending>();
  const [hash, setHash] = useState("");
  const [phase, setPhase] = useState<Progress>("IDLE");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const working = useRef(false);

  function restorePending() {
    const stored = key && localStorage.getItem(key);
    return stored ? JSON.parse(stored) as Pending : undefined;
  }

  useEffect(() => {
    setMounted(true);
    if (!key) return;
    function reload() {
      try {
        const stored = localStorage.getItem(key!);
        setPending(stored ? JSON.parse(stored) as Pending : undefined);
        if (stored) setPhase("PENDING");
        setStorageReady(true);
      } catch {
        setStorageReady(false);
        setError("Transaction tracking storage is unavailable. Enable it and reload before signing.");
      }
    }
    reload();
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, [key]);

  function disconnect() {
    activeWallet.current = "";
    setWallet("");
    setPhase("IDLE");
    setIds(undefined);
    setLookup("");
    setView(undefined);
    setReview(undefined);
    setHash("");
    setStatus("");
    setError("");
  }

  useEffect(() => {
    if (!wallet) return;
    const watcher = new WatchWalletChanges(1_500);
    watcher.watch((next) => {
      if (activeWallet.current !== wallet) return;
      if (next.error || next.address !== wallet || next.networkPassphrase !== NETWORK) {
        disconnect();
        setError("Freighter account or network changed. Connect the account on Testnet.");
      }
    });
    return () => watcher.stop();
  }, [wallet]);

  async function run(operation: () => Promise<unknown>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await operation();
    } catch (problem) {
      if (problem instanceof WalletDeclined) setStatus(problem.message);
      else setError(message(problem));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function connect() {
    if (!client) return;
    disconnect();
    const account = await connectWallet(NETWORK);
    await client.settings(account);
    activeWallet.current = account;
    setWallet(account);
    const owned = await loadOwnerPledges(client, account);
    if (owned?.length && activeWallet.current === account) {
      const latest = await client.getPledge(account, owned[0]);
      if (activeWallet.current === account) showPledge(latest);
    }
  }

  async function loadOwnerPledges(api: PledgeClient, account: string) {
    try {
      const owned = (await api.ownerPledges(account)).reverse();
      if (activeWallet.current === account) setIds(owned);
      return owned;
    } catch (problem) {
      if (activeWallet.current !== account) return;
      setIds(undefined);
      setError(`Could not load your pledge IDs. ${message(problem)}`);
    }
  }

  async function openPledge(id: bigint) {
    if (!client || !wallet) return;
    setView(undefined);
    const read = await client.getPledge(wallet, id);
    if (activeWallet.current !== wallet) return;
    showPledge(read);
    setStatus(`Read pledge #${id} at ledger ${read.ledger}.`);
  }

  function showPledge(read: PledgeRead) {
    setView(read);
    setLookup(String(read.pledge.id));
  }

  async function withTransactionLock(fn: () => Promise<void>) {
    if (!key || !storageReady) throw new Error("Transaction tracking is unavailable.");
    if (!navigator.locks) throw new Error("Open PledgeKeep in a Freighter-compatible browser with Web Locks support.");
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      if (!lock) throw new Error("Another PledgeKeep tab is handling a transaction.");
      await fn();
    });
  }

  async function confirm(api: PledgeClient, record: Pending) {
    setStatus("");
    setHash(record.hash);
    const result = await api.verify(wallet, record, setPhase);
    if (result.outcome === "unknown") {
      setStatus("");
      setError(result.message);
      return;
    }
    localStorage.removeItem(key!);
    setPending(undefined);
    if (result.outcome !== "confirmed") {
      setStatus("");
      setError(result.message);
      return;
    }
    if (activeWallet.current !== wallet) return;
    showPledge(result.read);
    if (record.action.method === "create_pledge") setReview(undefined);
    const outcomes = {
      create_pledge: "Stake locked",
      record_checkin: "Check-in recorded",
      claim_refund: "Stake refunded",
      settle_forfeit: "Stake transferred to the forfeit recipient",
    };
    setStatus(`${outcomes[record.action.method]}. Verified pledge #${result.read.pledge.id} at ledger ${result.read.ledger}.`);
    if (record.action.method === "create_pledge") await loadOwnerPledges(api, wallet);
  }

  async function submit(buildAction: () => Action | Promise<Action>) {
    if (!client || !wallet) return;
    await withTransactionLock(async () => {
      const previous = restorePending();
      if (previous) {
        setPending(previous);
        throw new Error("Check the existing transaction before signing another.");
      }
      setHash("");
      try {
        const action = await buildAction();
        const result = await client.submit(wallet, action, signWithFreighter, (record) => {
          localStorage.setItem(key!, JSON.stringify(record));
          setPending(record);
          setHash(record.hash);
        }, setPhase);
        if (result.rejection) {
          localStorage.removeItem(key!);
          setPending(undefined);
          throw new Error(result.rejection);
        }
        await confirm(client, result.pending);
      } catch (problem) {
        setPhase(restorePending() ? "PENDING" : problem instanceof WalletDeclined ? "IDLE" : "FAILED");
        setStatus("");
        throw problem;
      }
    });
  }

  function createPledge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const { ledgerTime, maxDuration } = await client.settings(wallet);
      const minutes = Number(form.get("minutes"));
      if (!Number.isInteger(minutes) || minutes < 1 || minutes * 60 > maxDuration) {
        throw new Error("Enter a duration from 1 to 10,080 minutes.");
      }
      const terms = {
        method: "create_pledge" as const,
        owner: wallet,
        referee: String(form.get("referee")).trim(),
        recipient: String(form.get("recipient")).trim(),
        stake: parseStake(String(form.get("stake"))),
        title: String(form.get("title")).trim(),
        checkins: Number(form.get("checkins")),
        deadline: ledgerTime + minutes * 60,
      };
      encodeAction(terms, wallet, ledgerTime, maxDuration);
      if (activeWallet.current === wallet) setReview(terms);
    });
  }

  const pledge = view?.pledge;
  const actions = view && wallet ? availableActions(view.pledge, wallet, view.ledgerTime) : undefined;
  const disabled = busy || Boolean(pending) || !storageReady;

  return (
    <main>
      <header>
        <h1>PledgeKeep</h1>
        <p>Stake Testnet USDC on a goal. Choose a peer to verify your check-ins.</p>
        <p>Stellar Testnet · test funds only</p>
        {config && <details>
          <summary>Contract and asset</summary>
          <p>Contract <code>{config.contractId}</code></p>
          <p>USDC asset contract <code>{USDC_ID}</code></p>
        </details>}
      </header>

      {configError && <p role="alert">{configError}</p>}
      {client && <section aria-labelledby="wallet">
        <h2 id="wallet">Wallet</h2>
        {wallet
          ? <><p><code>{wallet}</code></p><button disabled={busy} onClick={disconnect}>Disconnect</button></>
          : <button disabled={busy || !mounted} onClick={() => void run(connect)}>Connect Freighter</button>}
      </section>}

      {(phase !== "IDLE" || status || error || pending || hash) && <section aria-label="Transaction status">
        {phase !== "IDLE" && <p role="status">Transaction · {phase.toLowerCase().replaceAll("_", " ")}</p>}
        {status && <p role="status">{status}</p>}
        {error && <p role="alert">{error}</p>}
        {(pending || hash) && <p><a href={`https://stellar.expert/explorer/testnet/tx/${pending?.hash ?? hash}`}>View transaction hash</a><br /><code>{pending?.hash ?? hash}</code></p>}
        {pending && <>
          <p>Resolve this transaction before signing another. Connect a funded Testnet wallet to check it.</p>
          <button disabled={busy || !wallet} onClick={() => {
            if (!client) return;
            void run(() => withTransactionLock(async () => {
              const record = restorePending();
              if (record) await confirm(client, record);
            }));
          }}>Check transaction again</button>
        </>}
      </section>}

      {wallet && <div className="columns">
        <section aria-labelledby="open">
          <h2 id="open">Open a pledge</h2>
          <form onSubmit={(event) => { event.preventDefault(); void run(() => openPledge(parseId(lookup))); }}>
            <label>Pledge ID<input required inputMode="numeric" value={lookup} onChange={(event) => setLookup(event.target.value)} /></label>
            <button disabled={busy}>Read pledge</button>
          </form>
          {busy && !ids && <p role="status">Loading account data…</p>}
          {ids?.length === 0 && <p>This account has no pledges.</p>}
          <button disabled={busy} onClick={() => void run(() => loadOwnerPledges(client!, wallet))}>Refresh your pledge IDs</button>
          {ids && ids.length > 0 && <label>Your pledge IDs
            <select disabled={busy} value={ids.some((id) => String(id) === lookup) ? lookup : ""} onChange={(event) => {
              const id = event.target.value;
              if (id) void run(() => openPledge(parseId(id)));
            }}>
              <option value="">Select a pledge</option>
              {ids.map((id) => <option key={String(id)} value={String(id)}>#{String(id)}</option>)}
            </select>
          </label>}

          {pledge && view && <>
            <h3>{pledge.title} · #{String(pledge.id)}</h3>
            <p>{pledge.status === "Completed" ? "Refunded" : pledge.status} · {formatStake(pledge.stake)} USDC</p>
            <p>{pledge.completedCheckins} of {pledge.requiredCheckins} check-ins</p>
            <progress aria-label="Verified check-ins" value={pledge.completedCheckins} max={pledge.requiredCheckins} />
            <dl>
              <dt>Owner</dt><dd>{pledge.owner}</dd>
              <dt>Referee</dt><dd>{pledge.referee}</dd>
              <dt>Forfeit recipient</dt><dd>{pledge.forfeitRecipient}</dd>
              <dt>Deadline</dt><dd>{new Date(pledge.deadline * 1_000).toISOString()}</dd>
              <dt>Last read</dt><dd>Ledger {view.ledger} · {new Date(view.ledgerTime * 1_000).toISOString()}</dd>
            </dl>
            <button disabled={busy} onClick={() => void run(() => openPledge(pledge.id))}>Refresh from ledger</button>
            {actions?.checkin && <form onSubmit={(event) => {
              event.preventDefault();
              const proof = String(new FormData(event.currentTarget).get("proof")).trim();
              void run(() => submit(() => ({ method: "record_checkin", id: pledge.id, previous: pledge.completedCheckins, proof })));
            }}>
              <label>Proof hash (optional)<input name="proof" pattern="[a-fA-F0-9]{64}" maxLength={64} /></label>
              <button disabled={disabled}>Sign check-in</button>
            </form>}
            {actions?.refund && <button disabled={disabled} onClick={() => void run(() => submit(() =>
              ({ method: "claim_refund", id: pledge.id, stake: pledge.stake })))}>Claim refund</button>}
            {actions?.forfeit && <button disabled={disabled} onClick={() => void run(() => submit(() =>
              ({ method: "settle_forfeit", id: pledge.id, stake: pledge.stake })))}>Settle forfeiture</button>}
          </>}
        </section>

        <section aria-labelledby="create">
          <h2 id="create">Create a pledge</h2>
          <p>Meet the check-in target to reclaim your stake. If you miss it, anyone can send the stake to your chosen recipient after the deadline.</p>
          <form hidden={Boolean(review)} onSubmit={createPledge}>
            <label>Goal<input required name="title" maxLength={120} /></label>
            <label>Referee account<input required name="referee" maxLength={56} spellCheck={false} /></label>
            <label>Forfeit recipient account<input required name="recipient" maxLength={56} spellCheck={false} /></label>
            <label>Asset<select name="asset"><option value={USDC_ID}>Circle USDC · Stellar Testnet</option></select></label>
            <label>Stake (Testnet USDC)<input required name="stake" inputMode="decimal" /></label>
            <label>Required check-ins<input required name="checkins" type="number" min="1" max="100" defaultValue="2" /></label>
            <label>Duration in minutes<input required name="minutes" type="number" min="1" max="10080" defaultValue="1440" /></label>
            <button disabled={disabled}>Review pledge</button>
          </form>
          {review && <article aria-label="Review pledge terms">
            <h3>Review pledge terms</h3>
            <p>{review.title}</p>
            <dl>
              <dt>Stake to lock</dt><dd>{formatStake(review.stake)} Testnet USDC</dd>
              <dt>Asset contract</dt><dd>{USDC_ID}</dd>
              <dt>Owner and refund destination</dt><dd>{review.owner}</dd>
              <dt>Referee</dt><dd>{review.referee}</dd>
              <dt>Forfeit recipient</dt><dd>{review.recipient}</dd>
              <dt>Required check-ins</dt><dd>{review.checkins}</dd>
              <dt>Deadline (UTC)</dt><dd>{new Date(review.deadline * 1_000).toISOString()}</dd>
            </dl>
            <button disabled={disabled} onClick={() => setReview(undefined)}>Edit terms</button>
            <button disabled={disabled} onClick={() => void run(() => submit(() => review))}>Sign and lock stake</button>
          </article>}
        </section>
      </div>}
    </main>
  );
}
