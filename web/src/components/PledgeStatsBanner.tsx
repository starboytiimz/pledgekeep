"use client";

import React from "react";

export function PledgeStatsBanner({
  activeCount,
  totalStakedUsdc,
}: {
  activeCount: number;
  totalStakedUsdc: string;
}) {
  return (
    <section
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(2, 1fr)",
        gap: "0.75rem",
        margin: "1rem 0",
      }}
    >
      <div style={{ padding: "0.75rem", borderRadius: 10, background: "#fff", border: "1px solid #e2e8f0" }}>
        <small style={{ color: "#64748b" }}>Active Pledges</small>
        <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>{activeCount}</div>
      </div>
      <div style={{ padding: "0.75rem", borderRadius: 10, background: "#fff", border: "1px solid #e2e8f0" }}>
        <small style={{ color: "#64748b" }}>Total Locked Stake</small>
        <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>{totalStakedUsdc} USDC</div>
      </div>
    </section>
  );
}
