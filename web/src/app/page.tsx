"use client";

import React from "react";
import { canClaimRefund, pledgeProgressPercent, PledgeView } from "../lib/pledgekeep";
import { CreatePledgeForm } from "../components/CreatePledgeForm";
import { RefereeCheckInPanel } from "../components/RefereeCheckInPanel";

const SAMPLE_PLEDGES: PledgeView[] = [
  {
    id: 1,
    owner: "GA3M...OWNER",
    referee: "GC7P...REFEREE",
    forfeitRecipient: "GD2L...CHARITY",
    token: "USDC",
    stakeStroops: 50_0000000n,
    title: "Run 5km three times per week",
    requiredCheckins: 12,
    completedCheckins: 9,
    deadlineUnix: Math.floor(Date.now() / 1000) + 10 * 86400,
    status: "Active",
  },
];

export default function PledgeKeepDashboard() {
  return (
    <main style={{ maxWidth: 840, margin: "2rem auto", fontFamily: "system-ui, sans-serif", padding: "0 1rem" }}>
      <h1 style={{ margin: 0 }}>PledgeKeep</h1>
      <p style={{ color: "#555" }}>
        Peer-Verified Habit &amp; Goal Accountability Staking on Stellar Soroban
      </p>

      <CreatePledgeForm />

      <section style={{ display: "grid", gap: "1rem", marginTop: "1.5rem" }}>
        {SAMPLE_PLEDGES.map((p) => {
          const pct = pledgeProgressPercent(p);
          return (
            <article key={p.id} style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: "1rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <strong>{p.title}</strong>
                <span>{pct}% ({p.completedCheckins}/{p.requiredCheckins} check-ins)</span>
              </div>
              <small style={{ color: "#64748b" }}>
                Referee: {p.referee} &middot; Status: {p.status} &middot; Refundable: {canClaimRefund(p) ? "Yes" : "In Progress"}
              </small>
              <RefereeCheckInPanel pledgeId={p.id} />
            </article>
          );
        })}
      </section>
    </main>
  );
}
