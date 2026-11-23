export type PledgeStatus = "Active" | "Completed" | "Forfeited";

export interface PledgeView {
  id: number;
  owner: string;
  referee: string;
  forfeitRecipient: string;
  token: string;
  stakeStroops: bigint;
  title: string;
  requiredCheckins: number;
  completedCheckins: number;
  deadlineUnix: number;
  status: PledgeStatus;
}

export function pledgeProgressPercent(p: PledgeView): number {
  if (p.requiredCheckins <= 0) return 0;
  return Math.min(100, Math.round((p.completedCheckins / p.requiredCheckins) * 100));
}

export function canClaimRefund(p: PledgeView): boolean {
  return p.status === "Active" && p.completedCheckins >= p.requiredCheckins;
}

export function canSettleForfeit(p: PledgeView, nowUnix: number): boolean {
  return (
    p.status === "Active" &&
    nowUnix > p.deadlineUnix &&
    p.completedCheckins < p.requiredCheckins
  );
}
