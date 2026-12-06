import { getAddress, getNetwork, isConnected, requestAccess, signTransaction } from "@stellar/freighter-api";
import { StrKey } from "@stellar/stellar-sdk";

export class WalletDeclined extends Error {}

export async function currentWallet(passphrase: string): Promise<string> {
  const [account, network] = await Promise.all([getAddress(), getNetwork()]);
  if (account.error || !StrKey.isValidEd25519PublicKey(account.address)) {
    throw new Error("Connect or unlock Freighter.");
  }
  if (network.error || network.networkPassphrase !== passphrase) {
    throw new Error("Switch Freighter to Stellar Testnet.");
  }
  return account.address;
}

export async function connectWallet(passphrase: string): Promise<string> {
  const connection = await isConnected();
  if (connection.error || !connection.isConnected) throw new Error("Install or unlock Freighter.");
  const access = await requestAccess();
  if (access.error?.code === -4) throw new WalletDeclined("Wallet connection canceled.");
  if (access.error || !access.address) throw new Error("Freighter access is unavailable.");
  const current = await currentWallet(passphrase);
  if (current !== access.address) throw new Error("Freighter account changed. Connect again.");
  return current;
}

export async function signWithFreighter(xdr: string, passphrase: string, address: string): Promise<string> {
  if (await currentWallet(passphrase) !== address) throw new Error("The connected wallet changed. Reconnect before signing.");
  const signed = await signTransaction(xdr, { networkPassphrase: passphrase, address });
  if (signed.error?.code === -4) throw new WalletDeclined("Signature canceled. No transaction was submitted.");
  if (signed.error) throw new Error(`Freighter did not sign: ${signed.error.message || "signature declined"}`);
  if (!signed.signedTxXdr || signed.signerAddress !== address) throw new Error("Freighter returned the wrong signer.");
  if (await currentWallet(passphrase) !== address) throw new Error("The connected wallet changed during signing.");
  return signed.signedTxXdr;
}
