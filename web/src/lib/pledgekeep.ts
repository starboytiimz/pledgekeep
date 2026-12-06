export type PledgeStatus = "Active" | "Completed" | "Forfeited" | "Canceled";

export interface PledgeView {
  id: bigint;
  owner: string;
  referee: string;
  forfeitRecipient: string;
  token: string;
  stake: bigint;
  title: string;
  requiredCheckins: number;
  completedCheckins: number;
  deadline: number;
  status: PledgeStatus;
}

export const MAX_STAKE = (1n << 63n) - 1n;
export const MAX_ID = (1n << 64n) - 1n;
export const UNIT = 10_000_000n;

export function parseStake(input: string): bigint {
  const match = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(input.trim());
  if (!match) throw new Error("Enter a positive USDC amount with up to seven decimal places.");
  const stake = BigInt(match[1]) * UNIT + BigInt((match[2] ?? "").padEnd(7, "0"));
  if (stake < 1n || stake > MAX_STAKE) throw new Error("Stake is outside the supported range.");
  return stake;
}

export function formatStake(stake: bigint): string {
  const fraction = (stake % UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return fraction ? `${stake / UNIT}.${fraction}` : String(stake / UNIT);
}

export function parseId(input: string): bigint {
  if (!/^[1-9]\d{0,19}$/.test(input.trim())) throw new Error("Enter a valid pledge ID.");
  const id = BigInt(input);
  if (id > MAX_ID) throw new Error("Enter a valid pledge ID.");
  return id;
}

export function availableActions(pledge: PledgeView, account: string, ledgerTime: number) {
  const active = pledge.status === "Active";
  const complete = pledge.completedCheckins === pledge.requiredCheckins;
  return {
    checkin: active && !complete && ledgerTime <= pledge.deadline && account === pledge.referee,
    refund: active && complete && account === pledge.owner,
    forfeit: active && !complete && ledgerTime > pledge.deadline,
  };
}
