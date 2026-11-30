/**
 * Soroban RPC & XDR invocation builder for PledgeKeep accountability staking contracts.
 */

export interface SorobanNetworkConfig {
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
}

export const TESTNET_CONFIG: SorobanNetworkConfig = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  contractId: process.env.NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID ?? "",
};

export interface PledgeCallSpec {
  contractId: string;
  method: "create_pledge" | "record_checkin" | "claim_refund" | "settle_forfeit";
  sourceAccount: string;
  args: Array<{ type: "address" | "i128" | "u64" | "u32" | "string"; value: string }>;
}

export function buildCreatePledgeCall(params: {
  contractId: string;
  owner: string;
  referee: string;
  forfeitRecipient: string;
  token: string;
  stakeStroops: bigint;
  title: string;
  requiredCheckins: number;
  deadlineUnix: number;
}): PledgeCallSpec {
  if (params.stakeStroops <= 0n) {
    throw new Error("Stake must be positive stroops");
  }
  if (params.owner === params.referee) {
    throw new Error("Referee cannot be the pledge owner");
  }
  if (params.requiredCheckins <= 0) {
    throw new Error("Required check-ins must be at least 1");
  }
  return {
    contractId: params.contractId,
    method: "create_pledge",
    sourceAccount: params.owner,
    args: [
      { type: "address", value: params.owner },
      { type: "address", value: params.referee },
      { type: "address", value: params.forfeitRecipient },
      { type: "address", value: params.token },
      { type: "i128", value: params.stakeStroops.toString() },
      { type: "string", value: params.title },
      { type: "u32", value: String(params.requiredCheckins) },
      { type: "u64", value: String(params.deadlineUnix) },
    ],
  };
}

export function buildRecordCheckinCall(
  contractId: string,
  referee: string,
  pledgeId: number
): PledgeCallSpec {
  return {
    contractId,
    method: "record_checkin",
    sourceAccount: referee,
    args: [{ type: "u64", value: String(pledgeId) }],
  };
}

export function buildClaimRefundCall(
  contractId: string,
  owner: string,
  pledgeId: number
): PledgeCallSpec {
  return {
    contractId,
    method: "claim_refund",
    sourceAccount: owner,
    args: [{ type: "u64", value: String(pledgeId) }],
  };
}

export function buildSettleForfeitCall(
  contractId: string,
  caller: string,
  pledgeId: number
): PledgeCallSpec {
  return {
    contractId,
    method: "settle_forfeit",
    sourceAccount: caller,
    args: [{ type: "u64", value: String(pledgeId) }],
  };
}

export async function simulateTransactionXdr(
  config: SorobanNetworkConfig,
  transactionXdr: string
): Promise<{ minResourceFee: string; latestLedger: number; ok: boolean; error?: string }> {
  const res = await fetch(config.rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "simulateTransaction",
      params: { transaction: transactionXdr },
    }),
  });
  if (!res.ok) {
    throw new Error(`Soroban RPC HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    result?: { minResourceFee?: string; latestLedger?: number; error?: string };
    error?: { message?: string };
  };
  if (payload.error) {
    return { minResourceFee: "0", latestLedger: 0, ok: false, error: payload.error.message };
  }
  return {
    minResourceFee: payload.result?.minResourceFee ?? "0",
    latestLedger: payload.result?.latestLedger ?? 0,
    ok: !payload.result?.error,
    error: payload.result?.error,
  };
}
