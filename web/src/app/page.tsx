"use client";

import React, { useState } from "react";
import { canClaimRefund, canSettleForfeit, pledgeProgressPercent, PledgeView } from "../lib/pledgekeep";
import {
  buildClaimRefundCall,
  buildCreatePledgeCall,
  buildRecordCheckinCall,
  buildSettleForfeitCall,
  fetchPledgeRpc,
  PledgeCallSpec,
  submitPledgeCall,
  TESTNET_CONFIG,
} from "../lib/soroban";
import { signTransactionWithFreighter } from "../lib/wallet";
import { PledgeStatsBanner } from "../components/PledgeStatsBanner";

interface ReceiptItem {
  id: string;
  method: string;
  note: string;
  spec: PledgeCallSpec;
  at: string;
  txHash?: string;
  explorerUrl?: string;
  broadcastError?: string;
}

const NOW = Math.floor(Date.now() / 1000);

const INITIAL_PLEDGES: PledgeView[] = [
  {
    id: 1,
    owner: "GOWNER...HABIT",
    referee: "GREFEREE...COACH",
    forfeitRecipient: "GCHARITY...OPEN",
    token: "CUSDC...SAC",
    stakeStroops: 50_0000000n,
    title: "Run 5km 4x This Week",
    requiredCheckins: 4,
    completedCheckins: 3,
    deadlineUnix: NOW + 3 * 86400,
    status: "Active",
  },
  {
    id: 2,
    owner: "GOWNER...HABIT",
    referee: "GREFEREE...PEER",
    forfeitRecipient: "GCHARITY...OPEN",
    token: "CUSDC...SAC",
    stakeStroops: 100_0000000n,
    title: "Ship 5 Daily Soroban PRs",
    requiredCheckins: 5,
    completedCheckins: 5,
    deadlineUnix: NOW + 2 * 86400,
    status: "Active",
  },
];

export default function PledgeKeepDashboard() {
  const [tab, setTab] = useState<"goals" | "create" | "referee" | "receipts">("goals");
  const [pledges, setPledges] = useState<PledgeView[]>(INITIAL_PLEDGES);
  const [receipts, setReceipts] = useState<ReceiptItem[]>([]);
  const [banner, setBanner] = useState<string | null>(null);

  const [title, setTitle] = useState("Morning Study 60m Daily");
  const [stakeUsdc, setStakeUsdc] = useState("40");
  const [targetCheckins, setTargetCheckins] = useState("5");
  const [days, setDays] = useState("7");
  const [refereeAddr, setRefereeAddr] = useState("GREFEREE...MENTOR");
  const [charityAddr, setCharityAddr] = useState("GCHARITY...PUBLIC");

  const contractId = TESTNET_CONFIG.contractId || "CPLEDGEKEEP_TESTNET_DEMO";
  const activePledges = pledges.filter((p) => p.status === "Active");
  const totalLocked = activePledges.reduce((acc, p) => acc + p.stakeStroops, 0n);

  function recordReceipt(note: string, spec: PledgeCallSpec) {
    setReceipts((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        method: spec.method,
        note,
        spec,
        at: new Date().toLocaleTimeString(),
      },
      ...prev,
    ]);
    setBanner(note);
  }

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const stakeStroops = BigInt(Math.round(Number(stakeUsdc) * 1e7));
    const req = Math.max(1, Number(targetCheckins));
    const deadlineUnix = Math.floor(Date.now() / 1000) + Math.max(1, Number(days)) * 86400;
    const owner = "GOWNER...HABIT";
    const spec = buildCreatePledgeCall({
      contractId,
      owner,
      referee: refereeAddr,
      forfeitRecipient: charityAddr,
      token: "CUSDC...SAC",
      stakeStroops,
      title,
      requiredCheckins: req,
      deadlineUnix,
    });
    const nextId = pledges.length + 1;
    setPledges((prev) => [
      {
        id: nextId,
        owner,
        referee: refereeAddr,
        forfeitRecipient: charityAddr,
        token: "CUSDC...SAC",
        stakeStroops,
        title,
        requiredCheckins: req,
        completedCheckins: 0,
        deadlineUnix,
        status: "Active",
      },
      ...prev,
    ]);
    recordReceipt(`Created pledge #${nextId}: "${title}" ($${stakeUsdc} USDC).`, spec);
    setTab("goals");
  }

  function handleRefereeCheckin(p: PledgeView) {
    const spec = buildRecordCheckinCall(contractId, p.referee, p.id);
    setPledges((prev) =>
      prev.map((item) =>
        item.id === p.id ? { ...item, completedCheckins: item.completedCheckins + 1 } : item
      )
    );
    recordReceipt(`Referee attested check-in #${p.completedCheckins + 1} for "${p.title}".`, spec);
  }

  function handleClaimRefund(p: PledgeView) {
    const spec = buildClaimRefundCall(contractId, p.owner, p.id);
    setPledges((prev) =>
      prev.map((item) => (item.id === p.id ? { ...item, status: "Completed" } : item))
    );
    recordReceipt(`Claimed full $${Number(p.stakeStroops) / 1e7} USDC refund for "${p.title}".`, spec);
  }

  function handleSettleForfeit(p: PledgeView) {
    const spec = buildSettleForfeitCall(contractId, "GCALLER...KEEPER", p.id);
    setPledges((prev) =>
      prev.map((item) => (item.id === p.id ? { ...item, status: "Forfeited" } : item))
    );
    recordReceipt(`Settled forfeit for "${p.title}" -> ${p.forfeitRecipient}.`, spec);
  }

  return (
    <main style={{ maxWidth: 900, margin: "2rem auto", fontFamily: "system-ui, sans-serif", padding: "0 1rem" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
        <div>
          <h1 style={{ margin: 0 }}>PledgeKeep</h1>
          <p style={{ margin: "0.25rem 0 0", color: "#475569" }}>
            Peer-Verified Habit &amp; Goal Accountability Staking on Soroban
          </p>
        </div>
        <button
          type="button"
          aria-label="Sync active pledge state from Soroban RPC"
          onClick={async () => {
            const res = await fetchPledgeRpc(TESTNET_CONFIG, "GOWNER...HABIT", 1);
            setBanner(
              res.live
                ? `Synced live Soroban RPC ledger #${res.latestLedger}.`
                : `RPC sync status: ${res.reason ?? "offline demo mode"}`
            );
          }}
          style={{
            padding: "0.5rem 0.9rem",
            borderRadius: 8,
            border: "1px solid #cbd5e1",
            background: "#fff",
            color: "#0f172a",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          Sync RPC
        </button>
      </header>

      <PledgeStatsBanner
        activeCount={activePledges.length}
        totalStakedUsdc={(Number(totalLocked) / 1e7).toFixed(2)}
      />

      {banner && (
        <div role="status" aria-live="polite" style={{ padding: "0.65rem 1rem", marginBottom: "1rem", borderRadius: 8, background: "#f1f5f9", border: "1px solid #cbd5e1" }}>
          {banner}
        </div>
      )}

      <nav role="tablist" aria-label="PledgeKeep sections" style={{ display: "flex", gap: "0.5rem", marginBottom: "1.25rem", flexWrap: "wrap" }}>
        {(["goals", "create", "referee", "receipts"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            style={{
              padding: "0.5rem 1rem",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              background: tab === t ? "#0f172a" : "#fff",
              color: tab === t ? "#fff" : "#0f172a",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            {t === "goals"
              ? "Live Streak Tracker"
              : t === "create"
              ? "Create Pledge"
              : t === "referee"
              ? "Referee Portal"
              : `Receipts (${receipts.length})`}
          </button>
        ))}
      </nav>

      {tab === "goals" && (
        <section style={{ display: "grid", gap: "1rem" }}>
          {pledges.map((p) => {
            const pct = pledgeProgressPercent(p);
            const refundable = canClaimRefund(p);
            const forfeitable = canSettleForfeit(p, Math.floor(Date.now() / 1000));
            return (
              <div key={p.id} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "1rem", background: "#fff" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{p.title}</strong>
                  <span style={{ fontSize: "0.85rem", fontWeight: 600, color: p.status === "Completed" ? "#15803d" : p.status === "Forfeited" ? "#b91c1c" : "#0369a1" }}>
                    {p.status} · ${(Number(p.stakeStroops) / 1e7).toFixed(2)} USDC
                  </span>
                </div>
                <p style={{ margin: "0.4rem 0", fontSize: "0.85rem", color: "#475569" }}>
                  Progress: {p.completedCheckins} / {p.requiredCheckins} check-ins ({pct}%) · Referee: {p.referee}
                </p>
                <div style={{ height: 8, background: "#e2e8f0", borderRadius: 99, overflow: "hidden", marginBottom: "0.75rem" }}>
                  <div style={{ width: `${pct}%`, height: "100%", background: "#16a34a" }} />
                </div>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  {refundable && (
                    <button
                      onClick={() => handleClaimRefund(p)}
                      style={{ padding: "0.45rem 0.9rem", borderRadius: 6, background: "#15803d", color: "#fff", border: "none", cursor: "pointer" }}
                    >
                      Claim 100% Refund
                    </button>
                  )}
                  {forfeitable && (
                    <button
                      onClick={() => handleSettleForfeit(p)}
                      style={{ padding: "0.45rem 0.9rem", borderRadius: 6, background: "#b91c1c", color: "#fff", border: "none", cursor: "pointer" }}
                    >
                      Settle Forfeit
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {tab === "create" && (
        <form onSubmit={handleCreate} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "1rem", background: "#fff", display: "grid", gap: "0.75rem" }}>
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Stake USDC on a New Habit Goal</h2>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Goal title" style={{ padding: "0.5rem", borderRadius: 6, border: "1px solid #cbd5e1" }} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem" }}>
            <input type="number" value={stakeUsdc} onChange={(e) => setStakeUsdc(e.target.value)} placeholder="Stake USDC" style={{ padding: "0.5rem", borderRadius: 6, border: "1px solid #cbd5e1" }} />
            <input type="number" value={targetCheckins} onChange={(e) => setTargetCheckins(e.target.value)} placeholder="Required check-ins" style={{ padding: "0.5rem", borderRadius: 6, border: "1px solid #cbd5e1" }} />
            <input type="number" value={days} onChange={(e) => setDays(e.target.value)} placeholder="Deadline (days)" style={{ padding: "0.5rem", borderRadius: 6, border: "1px solid #cbd5e1" }} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
            <input value={refereeAddr} onChange={(e) => setRefereeAddr(e.target.value)} placeholder="Referee Stellar Address" style={{ padding: "0.5rem", borderRadius: 6, border: "1px solid #cbd5e1" }} />
            <input value={charityAddr} onChange={(e) => setCharityAddr(e.target.value)} placeholder="Forfeit Charity Address" style={{ padding: "0.5rem", borderRadius: 6, border: "1px solid #cbd5e1" }} />
          </div>
          <div>
            <button type="submit" style={{ padding: "0.55rem 1.1rem", borderRadius: 6, background: "#0f172a", color: "#fff", border: "none", cursor: "pointer" }}>
              Lock USDC Pledge
            </button>
          </div>
        </form>
      )}

      {tab === "referee" && (
        <section style={{ display: "grid", gap: "0.75rem" }}>
          {activePledges.map((p) => (
            <div key={p.id} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "1rem", background: "#fff", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <strong>{p.title}</strong>
                <div style={{ fontSize: "0.85rem", color: "#475569" }}>
                  Check-ins verified: {p.completedCheckins}/{p.requiredCheckins} · Referee: {p.referee}
                </div>
              </div>
              <button
                onClick={() => handleRefereeCheckin(p)}
                style={{ padding: "0.45rem 0.9rem", borderRadius: 6, background: "#0369a1", color: "#fff", border: "none", cursor: "pointer" }}
              >
                Attest Check-In
              </button>
            </div>
          ))}
        </section>
      )}

      {tab === "receipts" && (
        <section style={{ display: "grid", gap: "0.75rem" }}>
          {receipts.length === 0 ? (
            <p style={{ color: "#64748b" }}>No Soroban pledge transactions queued yet.</p>
          ) : (
            receipts.map((r) => (
              <div key={r.id} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "0.85rem 1rem", background: "#fff" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{r.method}</strong>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                    <small style={{ color: "#64748b" }}>{r.at}</small>
                    <button
                      onClick={async () => {
                        try {
                          const res = await submitPledgeCall(TESTNET_CONFIG, r.spec, signTransactionWithFreighter);
                          setReceipts((prev) =>
                            prev.map((item) =>
                              item.id === r.id
                                ? { ...item, txHash: res.txHash, explorerUrl: res.explorerUrl, broadcastError: res.error }
                                : item
                            )
                          );
                        } catch (err) {
                          setReceipts((prev) =>
                            prev.map((item) =>
                              item.id === r.id
                                ? { ...item, broadcastError: err instanceof Error ? err.message : "Broadcast failed" }
                                : item
                            )
                          );
                        }
                      }}
                      style={{ padding: "0.25rem 0.65rem", borderRadius: 6, border: "1px solid #cbd5e1", background: "#f8fafc", cursor: "pointer", fontSize: "0.8rem" }}
                    >
                      Broadcast via Freighter
                    </button>
                  </div>
                </div>
                <p style={{ margin: "0.3rem 0", fontSize: "0.9rem" }}>{r.note}</p>
                {r.explorerUrl && (
                  <p style={{ margin: "0.25rem 0", fontSize: "0.82rem" }}>
                    Submitted:{" "}
                    <a href={r.explorerUrl} target="_blank" rel="noreferrer" style={{ color: "#0369a1" }}>
                      {r.txHash}
                    </a>
                  </p>
                )}
                {r.broadcastError && (
                  <p style={{ margin: "0.25rem 0", fontSize: "0.82rem", color: "#b91c1c" }}>{r.broadcastError}</p>
                )}
                <pre style={{ margin: 0, fontSize: "0.78rem", background: "#f8fafc", padding: "0.5rem", borderRadius: 6, overflowX: "auto" }}>
                  {JSON.stringify(r.spec, null, 2)}
                </pre>
              </div>
            ))
          )}
        </section>
      )}
    </main>
  );
}
