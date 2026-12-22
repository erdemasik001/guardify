import Link from "next/link";
import { hardhat } from "viem/chains";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { GuardifyLogo } from "~~/components/GuardifyLogo";
import { siteLinks } from "~~/components/Header";
import { Faucet } from "~~/components/scaffold-eth";
import { useTargetNetwork } from "~~/hooks/scaffold-eth/useTargetNetwork";

/**
 * Site footer. On the local fork it keeps Scaffold-ETH's faucet and block explorer for testing.
 */
export const Footer = () => {
  const { targetNetwork } = useTargetNetwork();
  const isLocalNetwork = targetNetwork.id === hardhat.id;

  return (
    <footer className="footer-glow mt-4 px-4 sm:px-6 pt-20 pb-8 sm:pb-12">
      <div className="w-full max-w-6xl mx-auto rounded-3xl lg:rounded-4xl bg-base-100 p-6 sm:p-8 lg:p-10 flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5 font-heading text-xl font-bold">
            <GuardifyLogo />
            Guardify
          </div>
          <p className="m-0 max-w-sm text-sm text-base-content/75">
            A wallet for AI agents that limits how much they spend, and also where. Built for ChainShift 2026, testnet
            only.
          </p>
          <p className="m-0 text-xs text-base-content/70">Built on Scaffold-ETH 2</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          {siteLinks.map(({ label, href }) => (
            <a key={href} href={href} target="_blank" rel="noreferrer" className="hover:text-primary">
              {label}
            </a>
          ))}
          {isLocalNetwork && (
            <>
              <Faucet />
              <Link href="/blockexplorer" className="btn btn-primary btn-sm font-normal gap-1">
                <MagnifyingGlassIcon className="h-4 w-4" />
                <span>Block Explorer</span>
              </Link>
            </>
          )}
        </div>
      </div>
    </footer>
  );
};
