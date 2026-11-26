import React from "react";

export const metadata = {
  title: "PledgeKeep — Soroban Habit Accountability Staking",
  description: "Peer-verified habit and goal accountability staking app on Stellar Soroban",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#f8fafc", color: "#0f172a" }}>{children}</body>
    </html>
  );
}
