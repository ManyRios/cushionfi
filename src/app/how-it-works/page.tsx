import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";

const SIMPLE_STEPS = [
  {
    step: "1",
    title: "You have a crypto loan",
    body: "Suppose you lock $3,000 of ETH as collateral and borrow $2,000 USDC. If ETH drops below $2,500, standard lending apps sell your ETH and charge a 5% to 10% liquidation penalty.",
  },
  {
    step: "2",
    title: "You park spare USDC in your cushion",
    body: "Instead of leaving your loan exposed or closing it early, you deposit spare USDC into CushionFi. While markets are calm, that USDC earns yield.",
  },
  {
    step: "3",
    title: "ETH crashes? CushionFi pays a slice for you",
    body: "You pick a safety trigger (for example ETH at $2,750). In ~1 second, Reactive Omni detects the drop and tells CushionFi to pay back just $220 of your loan using your USDC cushion.",
  },
  {
    step: "4",
    title: "You keep 100% of your ETH",
    body: "Your loan is healthy again, you avoided a ~$160 liquidation penalty (paying only a $1.76 rescue fee), and you still own all your ETH when the market bounces back.",
  },
];

const WHY_POINTS = [
  {
    title: "Like overdraft protection for DeFi",
    detail:
      "You already know how bank overdraft protection moves money from savings to checking so you never bounce a payment. CushionFi does the exact same thing for crypto loans.",
  },
  {
    title: "Never sell your ETH at the bottom",
    detail:
      "Stop-loss bots sell your ETH right when the price crashes. CushionFi keeps every bit of your ETH untouched and reduces your USDC debt instead.",
  },
  {
    title: "Costs 10x less than getting liquidated",
    detail:
      "Liquidations punish you with a 5%–10% penalty on your collateral. CushionFi charges only 0.8% on the small rescue payment it actually makes.",
  },
  {
    title: "Runs 24/7 with zero off-chain bots",
    detail:
      "No centralized server to crash or API keys to leak. Reactive Omni watches price changes directly on-chain in ~1 second.",
  },
];

const COMPARISON_ROWS = [
  {
    feature: "What happens in a crash?",
    unprotected: "Your ETH gets seized and sold",
    stopLoss: "Your ETH gets sold for cash",
    cushionFi: "Your USDC cushion pays part of the loan; you keep your ETH",
  },
  {
    feature: "Cost when triggered",
    unprotected: "5%–10% liquidation penalty",
    stopLoss: "Swap fees + selling at the bottom",
    cushionFi: "0.8% fee on the rescued slice only",
  },
  {
    feature: "Does your backup cash earn yield?",
    unprotected: "No backup cash",
    stopLoss: "No",
    cushionFi: "Yes, earns yield while waiting",
  },
  {
    feature: "Needs a server or manual action?",
    unprotected: "Manual top-up before crash",
    stopLoss: "Depends on off-chain keepers",
    cushionFi: "100% automatic on-chain (~1s)",
  },
];

export default function HowItWorksPage() {
  return (
    <div className="min-h-screen flex flex-col bg-black">
      <SiteHeader />

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-10 px-4 py-10 sm:px-6 lg:px-8">
        {/* Plain-Language Hero */}
        <section className="cf-card p-7 sm:p-10 space-y-5">
          <div className="space-y-3 max-w-3xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-(--brand)">
              Plain-English Guide
            </p>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Overdraft protection for your crypto loan.
            </h1>
            <p className="text-base leading-relaxed text-(--muted)">
              When you borrow USDC against your ETH, a sudden price drop can liquidate your collateral and hit you with
              an 8% penalty. CushionFi prevents that automatically: it holds a USDC savings cushion for you and uses
              a small piece of it to pay down your debt before liquidation can happen.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/app"
              className="rounded-xl bg-(--brand) px-5 py-3 text-sm font-semibold text-(--brand-contrast)"
            >
              Open App
            </Link>
            <a
              href="#comparison"
              className="rounded-xl border border-(--border) bg-(--elevated) px-5 py-3 text-sm font-medium"
            >
              See Comparison
            </a>
          </div>
        </section>

        {/* Simple 4-Step Story */}
        <section aria-labelledby="story-heading" className="space-y-4">
          <div className="space-y-1">
            <h2 id="story-heading" className="text-2xl font-bold tracking-tight">
              How It Works in 60 Seconds
            </h2>
            <p className="text-sm text-(--muted)">
              One real-world example from start to finish.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {SIMPLE_STEPS.map((item) => (
              <article key={item.step} className="cf-card p-6 space-y-2.5">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-(--brand) bg-(--elevated) font-mono text-xs font-bold text-(--brand)">
                    {item.step}
                  </span>
                  <h3 className="text-base font-semibold">{item.title}</h3>
                </div>
                <p className="text-sm leading-relaxed text-(--muted)">{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Why Use CushionFi */}
        <section aria-labelledby="why-heading" className="space-y-4">
          <div className="space-y-1">
            <h2 id="why-heading" className="text-2xl font-bold tracking-tight">
              Why Use CushionFi
            </h2>
            <p className="text-sm text-(--muted)">
              Built so you never have to watch charts at 3 AM.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {WHY_POINTS.map((point) => (
              <article key={point.title} className="cf-card p-6 space-y-2">
                <h3 className="text-lg font-semibold text-(--brand)">{point.title}</h3>
                <p className="text-sm leading-relaxed text-(--muted)">{point.detail}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Comparison Table */}
        <section id="comparison" aria-labelledby="comparison-caption" className="space-y-4">
          <div className="space-y-1">
            <h2 id="comparison-caption" className="text-2xl font-bold tracking-tight">
              CushionFi vs. Other Options
            </h2>
          </div>

          <div tabIndex={0} role="region" aria-labelledby="comparison-caption" className="table-wrapper">
            <table className="cf-table">
              <thead>
                <tr>
                  <th scope="col">Question</th>
                  <th scope="col">Unprotected Loan</th>
                  <th scope="col">Stop-Loss Bot</th>
                  <th scope="col">CushionFi</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.feature}>
                    <th scope="row">{row.feature}</th>
                    <td data-label="Unprotected Loan" className="text-(--muted)">
                      {row.unprotected}
                    </td>
                    <td data-label="Stop-Loss Bot" className="text-(--muted)">
                      {row.stopLoss}
                    </td>
                    <td data-label="CushionFi" className="font-semibold text-(--brand)">
                      {row.cushionFi}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="cf-card p-6 sm:p-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">Ready to try it?</h2>
            <p className="text-sm text-(--muted)">
              Walk through Steps 1, 2, and 3 in the App and trigger a test crash to watch the auto-rescue live.
            </p>
          </div>
          <Link
            href="/app"
            className="rounded-xl bg-(--brand) px-5 py-3 text-sm font-semibold text-(--brand-contrast) shrink-0 text-center"
          >
            Open App
          </Link>
        </section>
      </main>
    </div>
  );
}
