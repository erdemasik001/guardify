"use client";

import Link from "next/link";
import { hardhat } from "viem/chains";
import { GuardifyLogo } from "~~/components/GuardifyLogo";
import { FaucetButton, RainbowKitCustomConnectButton } from "~~/components/scaffold-eth";
import { useTargetNetwork } from "~~/hooks/scaffold-eth";
import { WALLET } from "~~/utils/guardify/config";

const REPO = "https://github.com/erdemasik001/guardify";

export const siteLinks = [
  { label: "How it works", href: `${REPO}#readme` },
  { label: "Evidence", href: `${REPO}/blob/main/docs/evidence.md` },
  { label: "Contract", href: `https://sepolia.basescan.org/address/${WALLET}#code` },
  { label: "Source", href: REPO },
];

const linkStyle = "px-3 lg:px-4 py-1.5 rounded-xl text-sm hover:bg-base-100/70 whitespace-nowrap";

/**
 * Site header
 */
export const Header = () => {
  const { targetNetwork } = useTargetNetwork();
  const isLocalNetwork = targetNetwork.id === hardhat.id;

  return (
    <header className="relative z-20 shrink-0">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 h-18 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 shrink-0 font-heading text-xl font-bold lg:flex-1">
          <GuardifyLogo />
          Guardify
        </Link>
        <nav className="hidden md:flex items-center rounded-2xl p-1.5 bg-base-100/45 ring-1 ring-base-100/80 backdrop-blur-xl">
          {siteLinks.map(({ label, href }) => (
            <a key={href} href={href} target="_blank" rel="noreferrer" className={linkStyle}>
              {label}
            </a>
          ))}
          {isLocalNetwork && (
            <Link href="/debug" className={linkStyle}>
              Debug
            </Link>
          )}
        </nav>
        <div className="flex items-center justify-end shrink-0 lg:flex-1">
          <RainbowKitCustomConnectButton />
          {isLocalNetwork && <FaucetButton />}
        </div>
      </div>
    </header>
  );
};
