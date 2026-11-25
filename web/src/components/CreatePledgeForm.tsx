"use client";

import React, { useState } from "react";

export function CreatePledgeForm() {
  const [title, setTitle] = useState("Ship 1 feature per week");
  const [stakeUsdc, setStakeUsdc] = useState("50");
  const [checkins, setCheckins] = useState("4");
  const [feedback, setFeedback] = useState<string | null>(null);

  function handleValidate(e: React.FormEvent) {
    e.preventDefault();
    if (Number(stakeUsdc) <= 0 || Number(checkins) <= 0) {
      setFeedback("Stake and required check-ins must be positive.");
      return;
    }
    setFeedback(`Validated pledge "${title}" (${stakeUsdc} USDC, ${checkins} check-ins).`);
  }

  return (
    <form onSubmit={handleValidate} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "1rem", marginTop: "1rem" }}>
      <strong>Create Accountability Pledge</strong>
      <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.75rem" }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Goal title" />
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <input type="number" value={stakeUsdc} onChange={(e) => setStakeUsdc(e.target.value)} placeholder="Stake (USDC)" />
          <input type="number" value={checkins} onChange={(e) => setCheckins(e.target.value)} placeholder="Check-ins" />
          <button type="submit">Validate Pledge</button>
        </div>
      </div>
      {feedback && <p style={{ marginTop: "0.5rem", fontSize: "0.85rem", color: "#334155" }}>{feedback}</p>}
    </form>
  );
}
