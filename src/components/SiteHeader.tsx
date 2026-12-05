"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { NETWORK_OPTIONS } from "@/config/contracts";
import { BrandLogo } from "./BrandLogo";

export function SiteHeader() {
  const pathname = usePathname();
  const networkSelectId = useId();
  const { address, chainId, isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();

  return (
    <header className="sticky top-0 z-30 border-b border-(--border) bg-black/95 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-2.5 sm:px-6 lg:px-8">
        <Link href="/" className="inline-flex items-center rounded-lg focus-visible:outline-2">
          <BrandLogo />
        </Link>

        <nav aria-label="Primary" className="flex flex-wrap items-center gap-2">
          <Link
            href="/"
            aria-current={pathname === "/" ? "page" : undefined}
            className="nav-link rounded-lg border border-(--border) bg-(--elevated) px-3.5 py-2 text-sm font-medium transition-colors hover:border-(--brand)"
          >
            Home
          </Link>
          <Link
            href="/app"
            aria-current={pathname === "/app" ? "page" : undefined}
            className="nav-link rounded-lg border border-(--border) bg-(--elevated) px-3.5 py-2 text-sm font-semibold transition-colors hover:border-(--brand)"
          >
            Open App
          </Link>
          <Link
            href="/how-it-works"
            aria-current={pathname === "/how-it-works" ? "page" : undefined}
            className="nav-link rounded-lg border border-(--border) bg-(--elevated) px-3.5 py-2 text-sm font-semibold transition-colors hover:border-(--brand)"
          >
            How it works
          </Link>

          {isConnected ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center">
                <label htmlFor={networkSelectId} className="sr-only">
                  Select Network
                </label>
                <select
                  id={networkSelectId}
                  value={chainId ?? ""}
                  disabled={isSwitching}
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    if (Number.isFinite(nextId) && nextId > 0) {
                      switchChain({ chainId: nextId });
                    }
                  }}
                  className="rounded-lg border border-(--border) bg-(--elevated) px-2.5 py-2 text-xs font-medium text-foreground"
                >
                  <optgroup label="Testnet">
                    {NETWORK_OPTIONS.filter((n) => n.environment === "testnet").map((net) => (
                      <option key={net.id} value={net.id}>
                        {net.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Mainnet">
                    {NETWORK_OPTIONS.filter((n) => n.environment === "mainnet").map((net) => (
                      <option key={net.id} value={net.id}>
                        {net.label}
                      </option>
                    ))}
                  </optgroup>
                  {!NETWORK_OPTIONS.some((n) => n.id === chainId) && chainId && (
                    <option value={chainId}>Unsupported ({chainId})</option>
                  )}
                </select>
              </div>

              <button
                type="button"
                onClick={() => disconnect()}
                className="rounded-lg border border-(--border) bg-(--elevated) px-3 py-2 font-mono text-xs font-medium hover:cursor-pointer hover:border-(--status-danger)"
              >
                {address?.slice(0, 6)}...{address?.slice(-4)}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                const injectedConnector = connectors[0];
                if (injectedConnector) connect({ connector: injectedConnector });
              }}
              className="rounded-lg bg-(--brand) px-4 py-2 text-sm font-semibold text-(--brand-contrast) hover:cursor-pointer"
            >
              Connect Wallet
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
