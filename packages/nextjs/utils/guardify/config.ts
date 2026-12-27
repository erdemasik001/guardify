import addresses from "../../../../data/addresses.json";
import { type Abi, type Address, getAddress } from "viem";
import deployedContracts from "~~/contracts/deployedContracts";

/**
 * The Guardify deployment the dashboard watches. Addresses come from `data/addresses.json` at the repository root,
 * which `ResetDemo` updates. A redeploy picks up new escrows. The contracts are the same on Base Sepolia and on a
 * local anvil fork of it.
 */
export const BASE_SEPOLIA_ID = 84532;

const base = deployedContracts[BASE_SEPOLIA_ID];

export const walletAbi = base.AgentWallet.abi as Abi;
export const registryAbi = base.VerificationRegistry.abi as Abi;

export const WALLET = getAddress(addresses.wallet);
export const REGISTRY = getAddress(addresses.registry);
export const USDC = getAddress(addresses.usdc);
export const OWNER = getAddress(addresses.owner);
export const AGENT = getAddress(addresses.agent);
/** First block of the wallet's history (its deployment). */
export const DEPLOY_BLOCK = BigInt(base.AgentWallet.deployedOnBlock ?? 0);
/** First block of the current demo run (the last ResetDemo). The dashboard's default view starts here. */
export const RESET_BLOCK = BigInt(addresses.resetBlock ?? 0);
/** Agent expiry ResetDemo uses; "Restore agent" sets the same value. */
export const DEFAULT_AGENT_EXPIRY = 1_799_107_200n;
export const USDC_DECIMALS = 6;

/** Verifier fees go to each verifier's own address. Until 19 December they went to the owner. */
export const FEE_RECIPIENTS: Address[] = [
  "0xF2a9F2443334CF5C38F1BE6e6e3B81056E8cF02F",
  "0xEb6755393ac1bDf0C675F4aF45132223017B7388",
  "0x3E60BF772052d213cb35541EaB153F85AE08a43c",
  OWNER,
];

const named: Record<string, string> = {
  wallet: "AgentWallet",
  registry: "Registry",
  usdc: "USDC",
  owner: "owner",
  agent: "agent",
  demoEscrow: "DemoEscrow",
  fakeEscrow: "FakeEscrow",
  dataApi: "data API",
  freelancer: "freelancer",
  supplier: "supplier",
};

/** Escrows from earlier runs, still in the wallet's history. */
const previous: Record<string, string> = {
  "0xE044f35d04CD9183100226c9309f524e1c38dC61": "DemoEscrow (run 1)",
  "0xA04D16EF3697845815FFbbEe1B0AE850EBe8F4e6": "FakeEscrow (run 1)",
  "0x46B1a489Afd4bF8F88f5f2f1c23cE0C475f867Fa": "DemoEscrow (run 2)",
  "0xA7Dcf88414587B019DD1E3b66f6F75DEcC9A7390": "DemoEscrow (run 3)",
  "0x586dC7e44737C5f7C9213daB0f141cc72fc8AB56": "FakeEscrow (run 3)",
  "0x3B8253b1A65F546A8a60FB867b09554374765C71": "DemoEscrow (run 4)",
  "0xC73C029f25c2f18c9D2eE884DBb55eEbfa6a5600": "FakeEscrow (run 4)",
  "0xE9a70E179DF97eff091a4ccf266379B28E7D9d38": "DemoEscrow (run 5)",
  "0x32f85c219C2C737b344bdcedCb5924FAE37dC318": "FakeEscrow (run 5)",
  "0x2b151FFe314AfDdBdAba4060e7034aA13F340193": "DemoEscrow (run 6)",
  "0x18d6bE43c27368F665CD260373EFC7714A277CB6": "FakeEscrow (run 6)",
};

export const LABELS: Record<string, string> = Object.fromEntries([
  ...Object.entries(previous).map(([a, l]) => [a.toLowerCase(), l]),
  ...Object.entries(named)
    .filter(([key]) => typeof (addresses as Record<string, unknown>)[key] === "string")
    .map(([key, l]) => [((addresses as Record<string, unknown>)[key] as string).toLowerCase(), l]),
]);

export function labelOf(address: string | undefined): string | undefined {
  return address ? LABELS[address.toLowerCase()] : undefined;
}
