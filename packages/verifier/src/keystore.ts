import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Wallet } from "ethers";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

/**
 * Reads the keystore password from the macOS Keychain (item `guardify-keystore`), or from the file named by
 * GUARDIFY_KEYSTORE_PASSWORD_FILE. The value is kept in memory only and never logged.
 */
export function readKeystorePassword(): string {
  const file = process.env.GUARDIFY_KEYSTORE_PASSWORD_FILE;
  if (file) return readFileSync(file, "utf8").trim();
  return execFileSync("security", ["find-generic-password", "-s", "guardify-keystore", "-w"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

/** Decrypts a Foundry keystore (~/.foundry/keystores/<name>, Web3 secret storage v3). */
export async function loadKeystoreAccount(name: string, password: string): Promise<PrivateKeyAccount> {
  const json = readFileSync(join(homedir(), ".foundry", "keystores", name), "utf8");
  const wallet = await Wallet.fromEncryptedJson(json, password);
  return privateKeyToAccount(wallet.privateKey as `0x${string}`);
}
