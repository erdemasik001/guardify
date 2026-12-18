import Link from "next/link";
import { hardhat } from "viem/chains";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { SwitchTheme } from "~~/components/SwitchTheme";
import { Faucet } from "~~/components/scaffold-eth";
import { useTargetNetwork } from "~~/hooks/scaffold-eth/useTargetNetwork";

/**
 * Site footer. On the local fork it keeps Scaffold-ETH's faucet and block explorer for testing.
 */
export const Footer = () => {
  const { targetNetwork } = useTargetNetwork();
  const isLocalNetwork = targetNetwork.id === hardhat.id;

  return (
    <div className="min-h-0 py-5 px-4">
      <div className="flex flex-wrap justify-between items-center gap-2 text-sm w-full max-w-5xl mx-auto">
        <div className="flex gap-2 items-center">
          {isLocalNetwork && (
            <>
              <Faucet />
              <Link href="/blockexplorer" className="btn btn-primary btn-sm font-normal gap-1">
                <MagnifyingGlassIcon className="h-4 w-4" />
                <span>Block Explorer</span>
              </Link>
            </>
          )}
          <span className="opacity-60">
            Guardify · ChainShift 2026 · testnet only ·{" "}
            <a href="https://github.com/erdemasik001/guardify" target="_blank" rel="noreferrer" className="link">
              source
            </a>{" "}
            · built on Scaffold-ETH 2
          </span>
        </div>
        <SwitchTheme />
      </div>
    </div>
  );
};
