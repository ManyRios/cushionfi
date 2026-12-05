import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";

const KEY_PILLARS = [
  {
    tag: "01 / Overdraft Protection",
    title: "Never Lose Collateral in a Flash Crash",
    body: "Instead of watching your ETH get liquidated at a 5% to 10% penalty, CushionFi watches your loan on-chain and steps in before liquidation happens.",
  },
  {
    tag: "02 / Idle Yield",
    title: "Your Backup Cash Earns Yield 24/7",
    body: "Spare USDC sits inside an ERC-4626 reserve vault generating yield while markets are calm, and only deploys the exact slice needed during a drop.",
  },
  {
    tag: "03 / Sub-Second Reactive Omni",
    title: "Fully On-Chain in ~1 Second",
    body: "Powered by Reactive Omni (~1s CometBFT blocks), there are no centralized keeper servers or manual buttons to press at 3 AM.",
  },
];

const QUICK_FLOW = [
  {
    step: "Step 1",
    title: "Borrow Against Your ETH",
    text: "Lock WETH collateral and borrow USDC. You keep full upside exposure to ETH.",
  },
  {
    step: "Step 2",
    title: "Add a USDC Safety Cushion",
    text: "Deposit spare USDC (min $10) and pick the ETH price where auto-rescue kicks in.",
  },
  {
    step: "Step 3",
    title: "Auto-Rescue Saves Your ETH",
    text: "If ETH dips, CushionFi repays a slice of your USDC debt automatically for a 0.8% fee.",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-black">
      <SiteHeader />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-12 px-4 py-10 sm:px-6 lg:px-8">
        {/* Hero Section */}
        <section className="cf-card p-7 sm:p-11 space-y-6">
          <div className="space-y-4 max-w-3xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-(--brand)">
              Yield-Bearing Liquidation Defense
            </p>
            <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">
              Overdraft protection for your crypto loans.
            </h1>
            <p className="text-base leading-relaxed text-(--muted) sm:text-lg">
              CushionFi turns spare USDC into an automatic safety net for your ETH-backed loans.
              When the market drops, it repays just enough debt in ~1 second so you never get liquidated
              and keep 100% of your ETH.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/app"
              className="rounded-xl bg-(--brand) px-6 py-3.5 text-sm font-semibold text-(--brand-contrast)"
            >
              Open App
            </Link>
            <Link
              href="/how-it-works"
              className="rounded-xl border border-(--border) bg-(--elevated) px-6 py-3.5 text-sm font-semibold hover:border-(--brand)"
            >
              How it works
            </Link>
          </div>

          {/* 3-Metric Real Outcome Strip */}
          <div className="grid grid-cols-1 gap-4 pt-3 sm:grid-cols-3">
            <div className="rounded-xl border border-(--border) bg-(--elevated) p-4 space-y-1">
              <p className="text-xs text-(--muted)">Cost vs. Liquidation</p>
              <p className="font-mono text-xl font-bold text-(--status-safe)">0.8% vs 8.0% penalty</p>
            </div>
            <div className="rounded-xl border border-(--border) bg-(--elevated) p-4 space-y-1">
              <p className="text-xs text-(--muted)">Reaction Speed</p>
              <p className="font-mono text-xl font-bold">~1s Reactive Omni</p>
            </div>
            <div className="rounded-xl border border-(--border) bg-(--elevated) p-4 space-y-1">
              <p className="text-xs text-(--muted)">ETH Sold During Crash</p>
              <p className="font-mono text-xl font-bold">0% (Keep all ETH)</p>
            </div>
          </div>
        </section>

        {/* How It Protects You */}
        <section aria-labelledby="pillars-heading" className="space-y-4">
          <div className="space-y-1">
            <h2 id="pillars-heading" className="text-2xl font-bold tracking-tight">
              Why CushionFi Exists
            </h2>
            <p className="text-sm text-(--muted)">
              Stop choosing between leaving cash idle or losing collateral during sudden market dips.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {KEY_PILLARS.map((pillar) => (
              <article key={pillar.title} className="cf-card p-6 space-y-2.5">
                <p className="font-mono text-xs font-semibold text-(--brand)">{pillar.tag}</p>
                <h3 className="text-lg font-semibold">{pillar.title}</h3>
                <p className="text-sm leading-relaxed text-(--muted)">{pillar.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* 3-Step Preview */}
        <section aria-labelledby="flow-preview-heading" className="cf-card p-6 sm:p-8 space-y-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="flow-preview-heading" className="text-xl font-bold tracking-tight">
                How You Use It in 3 Simple Steps
              </h2>
              <p className="text-sm text-(--muted)">
                Set it once and let on-chain automation handle volatility.
              </p>
            </div>
            <Link
              href="/how-it-works"
              className="text-sm font-semibold text-(--brand) underline shrink-0"
            >
              Read full walkthrough
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {QUICK_FLOW.map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-(--border) bg-(--elevated) p-5 space-y-1.5"
              >
                <p className="font-mono text-xs font-semibold text-(--brand)">{item.step}</p>
                <h3 className="text-base font-semibold">{item.title}</h3>
                <p className="text-sm text-(--muted)">{item.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Concrete Numbers Example + CTA */}
        <section className="cf-card p-6 sm:p-8 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl">
            <h2 className="text-xl font-bold tracking-tight">
              Real Numbers: Pay $1.76 Instead of Losing $160
            </h2>
            <p className="text-sm leading-relaxed text-(--muted)">
              With $3,000 of ETH collateral and a $2,000 USDC loan, an 11% market dip puts you near liquidation.
              CushionFi pulls just $220 from your yield reserve, pays $1.76 in rescue fees, and restores your loan
              to safety while leaving all 1.0 ETH untouched in your position.
            </p>
          </div>
          <Link
            href="/app"
            className="rounded-xl bg-(--brand) px-6 py-3.5 text-sm font-semibold text-(--brand-contrast) shrink-0 text-center"
          >
            Open App & Try Crash Demo
          </Link>
        </section>
      </main>
    </div>
  );
}
