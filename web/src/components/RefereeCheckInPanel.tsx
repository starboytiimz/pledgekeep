"use client";

import React, { useState } from "react";
import { connectFreighterWallet, WalletSession } from "../lib/wallet";

export function RefereeCheckInPanel({ pledgeId }: { pledgeId: number }) {
  const [session, setSession] = useState<WalletSession | null>(null);
  const [status, setStatus] = useState<string>("");

  async function handleConnect() {
    try {
      const s = await connectFreighterWallet("TESTNET");
      setSession(s);
      setStatus("Ready to sign referee check-in");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Wallet error");
    }
  }

  return (
    <div style={{ marginTop: "1rem", padding: "0.75rem", background: "#f8fafc", borderRadius: 8 }}>
      <strong>Referee Attestation (Pledge #{pledgeId})</strong>
      <div style={{ marginTop: "0.5rem", display: "flex", gap: "0.5rem", alignItems: "center" }}>
        <button onClick={handleConnect} style={{ padding: "0.4rem 0.8rem", borderRadius: 6, cursor: "pointer" }}>
          {session ? `Referee: ${session.publicKey.slice(0, 6)}...` : "Connect Referee Wallet"}
        </button>
        {status && <small style={{ color: "#475569" }}>{status}</small>}
      </div>
    </div>
  );
}
