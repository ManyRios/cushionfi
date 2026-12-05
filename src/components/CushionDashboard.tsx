"use client";

import Link from "next/link";
import { useId, useMemo, useState, type FormEvent } from "react";
import { formatUnits, parseEther, parseUnits } from "viem";
import {
  useAccount,
  useConnect,
  useReadContract,
  useSwitchChain,
  useWatchContractEvent,
  useWriteContract,
} from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { base, baseSepolia } from "wagmi/chains";
import { wagmiConfig } from "@/config/wagmi";
import {
  BASE_SEPOLIA_TOKENS,
  BUFFER_VAULT_ABI,
  DEPLOYED_ADDRESSES,
  ERC20_ABI,
  hasLiveContracts,
  LENDING_MARKET_ABI,
  ORACLE_ABI,
  reactiveLasna,
  reactiveMainnet,
  WETH_ABI,
} from "@/config/contracts";
import {
  BPS_DENOMINATOR,
  classifyHealthFactor,
  computeHealthFactorBps,
  computeRescuePlan,
  formatHf,
  formatUsd,
  LIQ_THRESHOLD_BPS,
} from "@/lib/math";
import { RangeControl } from "./RangeControl";
import { SiteHeader } from "./SiteHeader";

interface TimelineEntry {
  id: string;
  timestamp: string;
  stage: "1. Price Dropped" | "2. Reactive Omni (~1s)" | "3. Loan Rescued";
  summary: string;
  txHash?: string;
  explorerUrl?: string;
}

export function CushionDashboard() {
  const liveMode = hasLiveContracts();
  const { address, chainId, isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const { switchChain, switchChainAsync, isPending: isSwitchingNetwork } = useSwitchChain();
  const { writeContractAsync, isPending: isTxPending } = useWriteContract();
  const [networkGroup, setNetworkGroup] = useState<"testnet" | "mainnet">("testnet");

  // Interactive sandbox state mirrors contract state when deployed addresses are unset.
  const [simEthPrice, setSimEthPrice] = useState(3000);
  const [simCollateralWeth, setSimCollateralWeth] = useState(1.0);
  const [simDebtUsdc, setSimDebtUsdc] = useState(2000);
  const [simReserveUsdc, setSimReserveUsdc] = useState(1000);
  const [simFeesEarnedUsdc, setSimFeesEarnedUsdc] = useState(0);
  const [simRescuedUsdc, setSimRescuedUsdc] = useState(0);
  const [simRescuesCount, setSimRescuesCount] = useState(0);
  const [simLastRescueAt, setSimLastRescueAt] = useState(0);

  // User form controls.
  const [collateralInput, setCollateralInput] = useState("0.03");
  const [borrowInput, setBorrowInput] = useState("32");
  const [reserveInput, setReserveInput] = useState("30");
  const [gasInput, setGasInput] = useState("0.002");
  const [triggerHfBps, setTriggerHfBps] = useState(11000);
  const [targetHfBps, setTargetHfBps] = useState(12500);
  const [cooldownSeconds, setCooldownSeconds] = useState("30");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [lastPipelineStage, setLastPipelineStage] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>(
    liveMode
      ? "Follow the 3 steps below: open a loan, add your USDC safety cushion, then simulate a crash."
      : "Sandbox ready: adjust the numbers or click Simulate Crash in Step 3 to see how CushionFi saves your ETH.",
  );
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);

  const colId = useId();
  const borrowId = useId();
  const reserveId = useId();
  const gasId = useId();
  const cooldownId = useId();

  // Live on-chain reads pinned to Base Sepolia (84532) regardless of active wallet chain.
  const { data: onChainPrice, refetch: refetchPrice } = useReadContract({
    address: DEPLOYED_ADDRESSES.oracle,
    abi: ORACLE_ABI,
    functionName: "currentPrice",
    chainId: baseSepolia.id,
    query: { enabled: liveMode },
  });

  const { data: onChainPosition, refetch: refetchPosition } = useReadContract({
    address: DEPLOYED_ADDRESSES.lendingMarket,
    abi: LENDING_MARKET_ABI,
    functionName: "getPosition",
    args: address ? [address] : undefined,
    chainId: baseSepolia.id,
    query: { enabled: liveMode && Boolean(address) },
  });

  const { data: onChainReserve, refetch: refetchReserve } = useReadContract({
    address: DEPLOYED_ADDRESSES.bufferVault,
    abi: BUFFER_VAULT_ABI,
    functionName: "getUserReserveUsdc",
    args: address ? [address] : undefined,
    chainId: baseSepolia.id,
    query: { enabled: liveMode && Boolean(address) },
  });

  const { data: onChainRescued } = useReadContract({
    address: DEPLOYED_ADDRESSES.bufferVault,
    abi: BUFFER_VAULT_ABI,
    functionName: "totalRescuedUsdc",
    chainId: baseSepolia.id,
    query: { enabled: liveMode },
  });

  const { data: onChainFees } = useReadContract({
    address: DEPLOYED_ADDRESSES.bufferVault,
    abi: BUFFER_VAULT_ABI,
    functionName: "totalFeesEarnedUsdc",
    chainId: baseSepolia.id,
    query: { enabled: liveMode },
  });

  const { data: onChainRescuesCount } = useReadContract({
    address: DEPLOYED_ADDRESSES.bufferVault,
    abi: BUFFER_VAULT_ABI,
    functionName: "totalRescuesCount",
    chainId: baseSepolia.id,
    query: { enabled: liveMode },
  });

  const { data: onChainProxyDebt } = useReadContract({
    address: DEPLOYED_ADDRESSES.bufferVault,
    abi: BUFFER_VAULT_ABI,
    functionName: "getProxyDebt",
    chainId: baseSepolia.id,
    query: { enabled: liveMode },
  });

  const { data: wethBalance } = useReadContract({
    address: BASE_SEPOLIA_TOKENS.weth,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: baseSepolia.id,
    query: { enabled: liveMode && Boolean(address) },
  });

  const { data: usdcBalance } = useReadContract({
    address: BASE_SEPOLIA_TOKENS.usdc,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: baseSepolia.id,
    query: { enabled: liveMode && Boolean(address) },
  });

  useWatchContractEvent({
    address: DEPLOYED_ADDRESSES.bufferVault,
    abi: BUFFER_VAULT_ABI,
    eventName: "RescueExecuted",
    chainId: baseSepolia.id,
    enabled: liveMode,
    onLogs(logs) {
      for (const log of logs) {
        const args = log.args as {
          repayAmount?: bigint;
          feeCharged?: bigint;
          newHealthFactorBps?: bigint;
        };
        const repaid = args.repayAmount ? Number(formatUnits(args.repayAmount, 6)) : 0;
        const fee = args.feeCharged ? Number(formatUnits(args.feeCharged, 6)) : 0;
        const hf = args.newHealthFactorBps ? Number(args.newHealthFactorBps) : 0;
        setLastPipelineStage(3);
        setTimeline((prev) => [
          {
            id: `${log.transactionHash}-${log.logIndex}`,
            timestamp: new Date().toLocaleTimeString(),
            stage: "3. Loan Rescued",
            summary: `Automatically paid ${formatUsd(repaid)} of your loan (fee ${formatUsd(fee)}). Safety score restored to ${formatHf(hf)}.`,
            txHash: log.transactionHash,
            explorerUrl: `https://sepolia.basescan.org/tx/${log.transactionHash}`,
          },
          ...prev,
        ]);
      }
      refetchPosition();
      refetchReserve();
      refetchPrice();
    },
  });

  const ethPriceUsd = liveMode && onChainPrice ? Number(formatUnits(onChainPrice, 8)) : simEthPrice;
  const collateralWeth =
    liveMode && onChainPosition ? Number(formatUnits(onChainPosition[0], 18)) : simCollateralWeth;
  const debtUsdc =
    liveMode && onChainPosition ? Number(formatUnits(onChainPosition[1], 6)) : simDebtUsdc;
  const reserveUsdc =
    liveMode && onChainReserve !== undefined ? Number(formatUnits(onChainReserve, 6)) : simReserveUsdc;

  const currentHfBps = useMemo(() => {
    if (liveMode && onChainPosition) {
      return Number(onChainPosition[3]);
    }
    return computeHealthFactorBps(collateralWeth, ethPriceUsd, debtUsdc);
  }, [liveMode, onChainPosition, collateralWeth, ethPriceUsd, debtUsdc]);

  const hfStatus = classifyHealthFactor(currentHfBps, triggerHfBps);
  const collateralUsd = collateralWeth * ethPriceUsd;

  // Compute human-readable ETH prices where liquidation and auto-rescue happen.
  const liquidationEthPrice = useMemo(() => {
    if (collateralWeth <= 0 || debtUsdc <= 0) return 0;
    return (debtUsdc * BPS_DENOMINATOR) / (collateralWeth * LIQ_THRESHOLD_BPS);
  }, [collateralWeth, debtUsdc]);

  const rescueEthPrice = useMemo(() => {
    if (collateralWeth <= 0 || debtUsdc <= 0) return 0;
    return (debtUsdc * triggerHfBps) / (collateralWeth * LIQ_THRESHOLD_BPS);
  }, [collateralWeth, debtUsdc, triggerHfBps]);

  const previewTriggerEthPrice = useMemo(() => {
    const col = collateralWeth > 0 ? collateralWeth : Number(collateralInput) || 0;
    const debt = debtUsdc > 0 ? debtUsdc : Number(borrowInput) || 0;
    if (col <= 0 || debt <= 0) return 0;
    return (debt * triggerHfBps) / (col * LIQ_THRESHOLD_BPS);
  }, [collateralWeth, collateralInput, debtUsdc, borrowInput, triggerHfBps]);

  const stressPreview = useMemo(
    () =>
      computeRescuePlan({
        collateralWeth: collateralWeth > 0 ? collateralWeth : Number(collateralInput) || 0,
        ethPriceUsd: ethPriceUsd * 0.85,
        debtUsdc: debtUsdc > 0 ? debtUsdc : Number(borrowInput) || 0,
        reserveUsdc: reserveUsdc > 0 ? reserveUsdc : Number(reserveInput) || 0,
        triggerHfBps,
        targetHfBps,
      }),
    [
      collateralWeth,
      collateralInput,
      ethPriceUsd,
      debtUsdc,
      borrowInput,
      reserveUsdc,
      reserveInput,
      triggerHfBps,
      targetHfBps,
    ],
  );

  const totalRescued =
    liveMode && onChainRescued !== undefined ? Number(formatUnits(onChainRescued, 6)) : simRescuedUsdc;
  const totalFees =
    liveMode && onChainFees !== undefined ? Number(formatUnits(onChainFees, 6)) : simFeesEarnedUsdc;
  const rescuesCount =
    liveMode && onChainRescuesCount !== undefined ? Number(onChainRescuesCount) : simRescuesCount;

  function appendTimeline(entry: Omit<TimelineEntry, "id" | "timestamp">) {
    setTimeline((prev) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        timestamp: new Date().toLocaleTimeString(),
      },
      ...prev.slice(0, 11),
    ]);
  }

  async function ensureBaseSepolia() {
    if (chainId !== baseSepolia.id) {
      await switchChainAsync({ chainId: baseSepolia.id });
    }
  }

  async function handleWrapEth() {
    const amount = Number(collateralInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      setStatusMessage("Enter a valid positive ETH amount first.");
      return;
    }

    if (!liveMode) {
      setStatusMessage(`Sandbox: wrapped ${amount} ETH into WETH.`);
      return;
    }

    try {
      await ensureBaseSepolia();
      setStatusMessage("Wrapping ETH to WETH...");
      const tx = await writeContractAsync({
        address: BASE_SEPOLIA_TOKENS.weth,
        abi: WETH_ABI,
        functionName: "deposit",
        value: parseEther(collateralInput),
        chainId: baseSepolia.id,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash: tx, chainId: baseSepolia.id });
      setStatusMessage(`Wrapped ${collateralInput} ETH into WETH (${tx.slice(0, 10)}...). Next, click Lock ETH & Borrow USDC.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "ETH wrap failed.");
    }
  }

  async function handlePositionSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      firstInvalid?.focus();
      return;
    }

    const col = Number(collateralInput);
    const borrow = Number(borrowInput);

    if (!liveMode) {
      setSimCollateralWeth(col);
      setSimDebtUsdc(borrow);
      setStatusMessage(
        `Step 1 complete: ${col} WETH locked as collateral and ${formatUsd(borrow)} USDC borrowed.`,
      );
      return;
    }

    try {
      await ensureBaseSepolia();
      const colWei = parseEther(collateralInput);
      const borrowUnits = parseUnits(borrowInput, 6);

      setStatusMessage("Step 1/3: Approving WETH...");
      const approveHash = await writeContractAsync({
        address: BASE_SEPOLIA_TOKENS.weth,
        abi: WETH_ABI,
        functionName: "approve",
        args: [DEPLOYED_ADDRESSES.lendingMarket, colWei],
        chainId: baseSepolia.id,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash: approveHash, chainId: baseSepolia.id });

      setStatusMessage("Step 2/3: Locking WETH collateral...");
      const depositHash = await writeContractAsync({
        address: DEPLOYED_ADDRESSES.lendingMarket,
        abi: LENDING_MARKET_ABI,
        functionName: "depositCollateral",
        args: [colWei],
        chainId: baseSepolia.id,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash: depositHash, chainId: baseSepolia.id });

      if (borrow > 0) {
        setStatusMessage("Step 3/3: Borrowing USDC...");
        const borrowHash = await writeContractAsync({
          address: DEPLOYED_ADDRESSES.lendingMarket,
          abi: LENDING_MARKET_ABI,
          functionName: "borrow",
          args: [borrowUnits],
          chainId: baseSepolia.id,
        });
        await waitForTransactionReceipt(wagmiConfig, { hash: borrowHash, chainId: baseSepolia.id });
      }
      await refetchPosition();
      setStatusMessage("Step 1 complete: Loan opened on-chain. Now add your USDC safety cushion in Step 2.");
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Loan transaction failed.");
    }
  }

  async function handleBufferSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      firstInvalid?.focus();
      return;
    }

    const reserve = Number(reserveInput);
    const cd = Number(cooldownSeconds);

    if (reserve > 0 && reserve + reserveUsdc < 10) {
      setStatusMessage("Minimum USDC safety cushion in Step 2 is 10 USDC.");
      return;
    }

    if (!liveMode) {
      setSimReserveUsdc(reserve);
      setStatusMessage(
        `Step 2 complete: ${formatUsd(reserve)} USDC cushion active. Now test a crash in Step 3.`,
      );
      return;
    }

    try {
      await ensureBaseSepolia();
      const reserveUnits = parseUnits(reserveInput, 6);
      if (reserve > 0) {
        setStatusMessage("Approving USDC reserve...");
        const approveUsdcHash = await writeContractAsync({
          address: BASE_SEPOLIA_TOKENS.usdc,
          abi: ERC20_ABI,
          functionName: "approve",
          args: [DEPLOYED_ADDRESSES.bufferVault, reserveUnits],
          chainId: baseSepolia.id,
        });
        await waitForTransactionReceipt(wagmiConfig, { hash: approveUsdcHash, chainId: baseSepolia.id });
      }

      setStatusMessage("Activating BufferVault protection...");
      const tx = await writeContractAsync({
        address: DEPLOYED_ADDRESSES.bufferVault,
        abi: BUFFER_VAULT_ABI,
        functionName: "configureAndDeposit",
        args: [reserveUnits, triggerHfBps, targetHfBps, cd, BigInt(0)],
        value: parseEther(gasInput || "0"),
        chainId: baseSepolia.id,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash: tx, chainId: baseSepolia.id });

      await refetchReserve();
      setStatusMessage(`Step 2 complete: Protection active (${tx.slice(0, 10)}...). Test a market crash in Step 3.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Protection setup failed.");
    }
  }

  async function handlePriceDrop(dropBps: number) {
    if (!liveMode) {
      const now = Math.floor(Date.now() / 1000);
      const cd = Number(cooldownSeconds) || 30;
      const oldPrice = simEthPrice;
      const nextPrice = Number(((oldPrice * (10_000 - dropBps)) / 10_000).toFixed(2));
      setSimEthPrice(nextPrice);
      setLastPipelineStage(1);

      appendTimeline({
        stage: "1. Price Dropped",
        summary: `ETH fell ${dropBps / 100}% from ${formatUsd(oldPrice)} to ${formatUsd(nextPrice)}.`,
      });

      const plan = computeRescuePlan({
        collateralWeth: simCollateralWeth,
        ethPriceUsd: nextPrice,
        debtUsdc: simDebtUsdc,
        reserveUsdc: simReserveUsdc,
        triggerHfBps,
        targetHfBps,
      });

      if (plan.triggered) {
        if (simLastRescueAt !== 0 && now - simLastRescueAt < cd) {
          setLastPipelineStage(2);
          appendTimeline({
            stage: "2. Reactive Omni (~1s)",
            summary: `Cooldown active (${cd - (now - simLastRescueAt)}s left). Prevented duplicate rescue.`,
          });
          setStatusMessage("Price updated inside cooldown window; duplicate rescue skipped.");
          return;
        }

        setLastPipelineStage(3);
        appendTimeline({
          stage: "2. Reactive Omni (~1s)",
          summary: `Safety score dropped to ${formatHf(plan.currentHfBps)}. Sent auto-repay order for ${formatUsd(plan.repayUsdc)}.`,
        });

        setSimDebtUsdc(Number(plan.newDebtUsdc.toFixed(2)));
        setSimReserveUsdc(Number(plan.newReserveUsdc.toFixed(2)));
        setSimFeesEarnedUsdc((prev) => Number((prev + plan.feeUsdc).toFixed(2)));
        setSimRescuedUsdc((prev) => Number((prev + plan.repayUsdc).toFixed(2)));
        setSimRescuesCount((prev) => prev + 1);
        setSimLastRescueAt(now);

        appendTimeline({
          stage: "3. Loan Rescued",
          summary: `Paid ${formatUsd(plan.repayUsdc)} from your USDC cushion (0.8% fee: ${formatUsd(plan.feeUsdc)}). Kept 100% of your ETH.`,
        });
        setStatusMessage(
          `Saved! CushionFi paid ${formatUsd(plan.repayUsdc)} of your loan so your ETH was not liquidated (saved ~${formatUsd(plan.liquidationPenaltySavedUsd)} penalty).`,
        );
      } else {
        setStatusMessage(`ETH dropped to ${formatUsd(nextPrice)}. Your loan is still safe above ${formatUsd(rescueEthPrice)}.`);
      }
      return;
    }

    try {
      await ensureBaseSepolia();
      setLastPipelineStage(1);
      const tx = await writeContractAsync({
        address: DEPLOYED_ADDRESSES.oracle,
        abi: ORACLE_ABI,
        functionName: "simulatePriceDrop",
        args: [BigInt(dropBps)],
        chainId: baseSepolia.id,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash: tx, chainId: baseSepolia.id });
      setLastPipelineStage(2);
      appendTimeline({
        stage: "1. Price Dropped",
        summary: `Simulated -${dropBps / 100}% ETH crash on-chain. Waiting ~1s for Reactive Omni callback.`,
        txHash: tx,
        explorerUrl: `https://sepolia.basescan.org/tx/${tx}`,
      });
      await refetchPrice();
      await refetchPosition();
      setStatusMessage("ETH price drop sent on-chain. Reactive Omni will rescue automatically in ~1–3 seconds.");
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Price drop simulation failed.");
    }
  }

  async function handleResetOrSyncPrice() {
    if (!liveMode) {
      setSimEthPrice(3000);
      setSimCollateralWeth(1.0);
      setSimDebtUsdc(2000);
      setSimReserveUsdc(1000);
      setSimLastRescueAt(0);
      setLastPipelineStage(0);
      setStatusMessage("Sandbox reset to $3,000 ETH, 1.0 WETH collateral, $2,000 loan, $1,000 USDC cushion.");
      return;
    }

    try {
      await ensureBaseSepolia();
      const tx = await writeContractAsync({
        address: DEPLOYED_ADDRESSES.oracle,
        abi: ORACLE_ABI,
        functionName: "syncChainlinkPrice",
        chainId: baseSepolia.id,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash: tx, chainId: baseSepolia.id });
      await refetchPrice();
      await refetchPosition();
      setStatusMessage(`Synced real Chainlink ETH price (${tx.slice(0, 10)}...).`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Chainlink sync failed.");
    }
  }

  const gaugePct = (bps: number) => Math.min(100, Math.max(0, ((bps - 8000) / 12000) * 100));
  const hfPercentWidth = Math.max(6, gaugePct(currentHfBps));

  return (
    <div className="min-h-screen flex flex-col bg-black">
      <SiteHeader />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {/* Compact Protocol Stats (Top of Dashboard) */}
        <section aria-label="Protocol overview" className="cf-card p-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5 text-xs">
            <div>
              <p className="text-(--muted)">Total Rescues</p>
              <p className="font-mono text-base font-bold tabular-nums">{rescuesCount}</p>
            </div>
            <div>
              <p className="text-(--muted)">Debt Saved</p>
              <p className="font-mono text-base font-bold tabular-nums">{formatUsd(totalRescued)}</p>
            </div>
            <div>
              <p className="text-(--muted)">Protocol Fees (0.8%)</p>
              <p className="font-mono text-base font-bold tabular-nums text-(--status-safe)">
                {formatUsd(totalFees)}
              </p>
            </div>
            <div>
              <p className="text-(--muted)">Yield Fee Spread</p>
              <p className="font-mono text-base font-bold tabular-nums">10.0%</p>
            </div>
            <div>
              <p className="text-(--muted)">Callback Gas Debt</p>
              <p className="font-mono text-base font-bold tabular-nums">
                {liveMode && onChainProxyDebt !== undefined
                  ? `${formatUnits(onChainProxyDebt, 18)} ETH`
                  : "0.0000 ETH"}
              </p>
            </div>
          </div>
        </section>

        {/* Wallet & Network Mode Bar (Mainnet / Testnet selector) */}
        <section aria-label="Wallet and network selection" className="cf-card p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-(--muted)">
                Network Environment:
              </span>
              <button
                type="button"
                disabled={isSwitchingNetwork}
                onClick={() => {
                  setNetworkGroup("testnet");
                  if (isConnected && chainId !== baseSepolia.id) {
                    switchChain({ chainId: baseSepolia.id });
                  }
                }}
                className="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:cursor-pointer disabled:hover:cursor-not-allowed"
                style={{
                  borderColor:
                    networkGroup === "testnet" ? "var(--brand)" : "var(--border)",
                  backgroundColor:
                    networkGroup === "testnet"
                      ? "color-mix(in oklab, var(--brand) 16%, var(--elevated))"
                      : "var(--elevated)",
                  color: networkGroup === "testnet" ? "var(--brand)" : "var(--foreground)",
                }}
              >
                Testnet
              </button>
              <button
                type="button"
                disabled={isSwitchingNetwork}
                onClick={() => {
                  setNetworkGroup("mainnet");
                  if (isConnected && chainId !== base.id) {
                    switchChain({ chainId: base.id });
                  }
                }}
                className="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:cursor-pointer disabled:hover:cursor-not-allowed"
                style={{
                  borderColor:
                    networkGroup === "mainnet" ? "var(--brand)" : "var(--border)",
                  backgroundColor:
                    networkGroup === "mainnet"
                      ? "color-mix(in oklab, var(--brand) 16%, var(--elevated))"
                      : "var(--elevated)",
                  color: networkGroup === "mainnet" ? "var(--brand)" : "var(--foreground)",
                }}
              >
                Mainnet
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {networkGroup === "testnet" ? (
                <>
                  <button
                    type="button"
                    disabled={!isConnected || isSwitchingNetwork}
                    onClick={() => switchChain({ chainId: baseSepolia.id })}
                    className="rounded-lg border border-(--border) bg-(--elevated) px-3 py-1.5 text-xs font-medium hover:cursor-pointer disabled:opacity-50 disabled:hover:cursor-not-allowed"
                  >
                    {chainId === baseSepolia.id ? "Active: Base Sepolia" : "Switch to Base Sepolia"}
                  </button>
                  <button
                    type="button"
                    disabled={!isConnected || isSwitchingNetwork}
                    onClick={() => switchChain({ chainId: reactiveLasna.id })}
                    className="rounded-lg border border-(--border) bg-(--elevated) px-3 py-1.5 text-xs font-medium hover:cursor-pointer disabled:opacity-50 disabled:hover:cursor-not-allowed"
                  >
                    {chainId === reactiveLasna.id ? "Active: Reactive Lasna" : "Switch to Reactive Lasna"}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!isConnected || isSwitchingNetwork}
                    onClick={() => switchChain({ chainId: base.id })}
                    className="rounded-lg border border-(--border) bg-(--elevated) px-3 py-1.5 text-xs font-medium hover:cursor-pointer disabled:opacity-50 disabled:hover:cursor-not-allowed"
                  >
                    {chainId === base.id ? "Active: Base Mainnet" : "Switch to Base Mainnet"}
                  </button>
                  <button
                    type="button"
                    disabled={!isConnected || isSwitchingNetwork}
                    onClick={() => switchChain({ chainId: reactiveMainnet.id })}
                    className="rounded-lg border border-(--border) bg-(--elevated) px-3 py-1.5 text-xs font-medium hover:cursor-pointer disabled:opacity-50 disabled:hover:cursor-not-allowed"
                  >
                    {chainId === reactiveMainnet.id ? "Active: Reactive Mainnet" : "Switch to Reactive Mainnet"}
                  </button>
                </>
              )}

              {!isConnected && (
                <button
                  type="button"
                  onClick={() => {
                    const injectedConnector = connectors[0];
                    if (injectedConnector) {
                      connect({
                        connector: injectedConnector,
                        chainId: networkGroup === "mainnet" ? base.id : baseSepolia.id,
                      });
                    }
                  }}
                  className="rounded-lg bg-(--brand) px-3.5 py-1.5 text-xs font-semibold text-(--brand-contrast) hover:cursor-pointer"
                >
                  Connect on {networkGroup === "mainnet" ? "Base Mainnet" : "Base Sepolia"}
                </button>
              )}
            </div>
          </div>
          {networkGroup === "mainnet" && (
            <p className="mt-2.5 text-xs text-(--status-warn)">
              Demo contracts are currently deployed on Base Sepolia Testnet. Switch back to Testnet to run live demo transactions.
            </p>
          )}
        </section>

        {/* Plain-English Value Proposition Banner */}
        <section className="cf-card p-6 sm:p-7 space-y-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2 max-w-2xl">
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Never get liquidated on a crypto loan again.
              </h1>
              <p className="text-sm leading-relaxed text-(--muted)">
                Think of CushionFi like <strong className="text-foreground">overdraft protection for your ETH loan</strong>.
                You deposit spare USDC into a savings cushion that earns yield. If ETH drops too close to liquidation,
                CushionFi automatically pays down just enough of your loan so you keep 100% of your ETH.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                href="/how-it-works"
                className="rounded-xl border border-(--border) bg-(--elevated) px-4 py-2.5 text-sm font-semibold hover:border-(--brand)"
              >
                How it works
              </Link>
              <a
                href="#step-3"
                className="rounded-xl bg-(--brand) px-4 py-2.5 text-sm font-semibold text-(--brand-contrast)"
              >
                Try Crash Demo
              </a>
            </div>
          </div>

          {/* 4 Simple Numbers Users Actually Care About */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-(--border) bg-(--elevated) p-4 space-y-1">
              <p className="text-xs font-medium text-(--muted)">Current ETH Price</p>
              <p className="font-mono text-2xl font-bold tabular-nums">{formatUsd(ethPriceUsd)}</p>
              <p className="text-xs text-(--muted)">
                {debtUsdc > 0
                  ? `Auto-rescue at ${formatUsd(rescueEthPrice)}`
                  : "Open a loan in Step 1"}
              </p>
            </div>

            <div className="rounded-xl border border-(--border) bg-(--elevated) p-4 space-y-1">
              <p className="text-xs font-medium text-(--muted)">Your Locked ETH</p>
              <p className="font-mono text-2xl font-bold tabular-nums">{collateralWeth.toFixed(4)} WETH</p>
              <p className="font-mono text-xs text-(--muted)">Worth {formatUsd(collateralUsd)}</p>
            </div>

            <div className="rounded-xl border border-(--border) bg-(--elevated) p-4 space-y-1">
              <p className="text-xs font-medium text-(--muted)">Your Borrowed Loan</p>
              <p className="font-mono text-2xl font-bold tabular-nums">{formatUsd(debtUsdc)}</p>
              <p className="text-xs text-(--muted)">
                {debtUsdc > 0
                  ? `Liquidation if ETH < ${formatUsd(liquidationEthPrice)}`
                  : "No active debt"}
              </p>
            </div>

            <div className="rounded-xl border border-(--border) bg-(--elevated) p-4 space-y-1">
              <p className="text-xs font-medium text-(--muted)">Your Safety Cushion</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-(--status-safe)">
                {formatUsd(reserveUsdc)}
              </p>
              <p className="text-xs text-(--muted)">
                {reserveUsdc > 0 ? "Protected & earning yield" : "Add USDC in Step 2"}
              </p>
            </div>
          </div>

          {/* Simple Safety Meter */}
          <div className="rounded-xl border border-(--border) bg-(--elevated) p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex items-center gap-2">
                <span className="font-medium">Loan Safety Score:</span>
                <span className="font-mono text-lg font-bold">{formatHf(currentHfBps)}</span>
              </div>
              <span
                className="rounded-full border border-(--border) bg-black px-3 py-0.5 text-xs font-semibold"
                style={{
                  color:
                    hfStatus.status === "healthy"
                      ? "var(--status-safe)"
                      : hfStatus.status === "watch"
                        ? "var(--status-warn)"
                        : "var(--status-danger)",
                }}
              >
                {hfStatus.label}
              </span>
            </div>

            <div className="h-3 w-full overflow-hidden rounded-full border border-(--border) bg-black">
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: `${hfPercentWidth}%`,
                  backgroundColor:
                    hfStatus.status === "healthy"
                      ? "var(--status-safe)"
                      : hfStatus.status === "watch"
                        ? "var(--status-warn)"
                        : "var(--status-danger)",
                }}
              />
            </div>

            <div className="flex flex-wrap justify-between gap-2 text-xs text-(--muted)">
              <span>Danger: below 1.00x (8% penalty)</span>
              <span>Auto-Rescue Trigger: {formatHf(triggerHfBps)}</span>
              <span>Safe Target: {formatHf(targetHfBps)}</span>
            </div>
          </div>
        </section>

        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-(--border) bg-(--card) px-4 py-3 text-sm"
        >
          <span className="font-semibold text-(--brand)">Next Step: </span>
          <span>{statusMessage}</span>
        </div>

        {/* Guided 3-Step Flow */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* STEP 1 */}
          <section className="cf-card p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-(--brand)">
                  Step 1 of 3
                </span>
                <h2 className="text-lg font-semibold">Open a Loan (or Use Your Existing Loan)</h2>
                <p className="text-xs text-(--muted)">
                  Lock ETH as collateral and borrow USDC. If you only have regular ETH, click Wrap ETH first.
                </p>
              </div>
              {liveMode && wethBalance !== undefined && (
                <span className="rounded-md bg-(--elevated) px-2.5 py-1 font-mono text-xs text-(--muted) shrink-0">
                  Wallet: {Number(formatUnits(wethBalance, 18)).toFixed(3)} WETH
                </span>
              )}
            </div>

            <form onSubmit={handlePositionSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={colId} className="block text-sm font-medium">
                    1a. How much ETH to lock?
                  </label>
                  <div className="flex gap-1.5">
                    {["0.01", "0.03", "0.05"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCollateralInput(preset)}
                        className="rounded border border-(--border) bg-(--elevated) px-2 py-0.5 font-mono text-xs hover:cursor-pointer hover:border-(--brand)"
                      >
                        {preset} ETH
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id={colId}
                  name="collateralWeth"
                  type="text"
                  inputMode="decimal"
                  required
                  pattern="^\d+(\.\d{1,18})?$"
                  value={collateralInput}
                  onChange={(e) => setCollateralInput(e.target.value)}
                  className="cf-input font-mono"
                />
                <div className="cf-error-msg">Error: Enter a valid positive ETH amount.</div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={borrowId} className="block text-sm font-medium">
                    1b. How much USDC to borrow?
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const col = Number(collateralInput) || 0;
                      const safeBorrow = Math.floor(col * ethPriceUsd * 0.62);
                      const minBorrow = Math.max(10, safeBorrow);
                      // Ensure collateral clears LendingMarket 75% LTV if ETH input is too small for 10 USDC.
                      if (ethPriceUsd > 0 && col * ethPriceUsd * 0.72 < minBorrow) {
                        const minCol = Math.ceil((minBorrow / (ethPriceUsd * 0.62)) * 1000) / 1000;
                        setCollateralInput(String(minCol));
                        setStatusMessage(
                          `Adjusted collateral to ${minCol} ETH so you can safely borrow the ${minBorrow} USDC minimum.`,
                        );
                      }
                      setBorrowInput(String(minBorrow));
                    }}
                    className="rounded border border-(--border) bg-(--elevated) px-2 py-0.5 font-mono text-xs hover:cursor-pointer hover:border-(--brand)"
                  >
                    Suggest Safe Amount
                  </button>
                </div>
                <input
                  id={borrowId}
                  name="borrowUsdc"
                  type="text"
                  inputMode="decimal"
                  required
                  pattern="^\d+(\.\d{1,6})?$"
                  value={borrowInput}
                  onChange={(e) => setBorrowInput(e.target.value)}
                  className="cf-input font-mono"
                />
                <div className="cf-error-msg">Error: Enter a valid USDC amount.</div>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  type="button"
                  disabled={isTxPending || (liveMode && !isConnected)}
                  onClick={handleWrapEth}
                  className="rounded-xl border border-(--border) bg-(--elevated) px-4 py-2.5 text-sm font-medium hover:cursor-pointer hover:border-(--brand) disabled:opacity-50 disabled:hover:cursor-not-allowed"
                >
                  First: Wrap ETH
                </button>
                <button
                  type="submit"
                  disabled={isTxPending || (liveMode && !isConnected)}
                  className="flex-1 rounded-xl bg-(--brand) px-4 py-2.5 text-sm font-semibold text-(--brand-contrast) hover:cursor-pointer disabled:opacity-50 disabled:hover:cursor-not-allowed"
                >
                  {liveMode ? "Second: Lock ETH & Borrow USDC" : "Update Sandbox Loan"}
                </button>
              </div>
            </form>
          </section>

          {/* STEP 2 */}
          <section className="cf-card p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-(--brand)">
                  Step 2 of 3
                </span>
                <h2 className="text-lg font-semibold">Add Your Automatic USDC Safety Cushion</h2>
                <p className="text-xs text-(--muted)">
                  Park spare USDC here (min 10 USDC). You can withdraw it anytime with yield if no crash happens.
                </p>
              </div>
              {liveMode && usdcBalance !== undefined && (
                <span className="rounded-md bg-(--elevated) px-2.5 py-1 font-mono text-xs text-(--muted) shrink-0">
                  Wallet: {Number(formatUnits(usdcBalance, 6)).toFixed(2)} USDC
                </span>
              )}
            </div>

            <form onSubmit={handleBufferSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={reserveId} className="block text-sm font-medium">
                    2a. USDC Safety Cushion Amount
                  </label>
                  <div className="flex gap-1.5">
                    {["10", "20", "30", "100"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setReserveInput(preset)}
                        className="rounded border border-(--border) bg-(--elevated) px-2 py-0.5 font-mono text-xs hover:cursor-pointer hover:border-(--brand)"
                      >
                        ${preset}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id={reserveId}
                  name="reserveUsdc"
                  type="text"
                  inputMode="decimal"
                  required
                  pattern="^\d+(\.\d{1,6})?$"
                  value={reserveInput}
                  onChange={(e) => setReserveInput(e.target.value)}
                  className="cf-input font-mono"
                />
                <div className="cf-error-msg">Error: Enter at least 10 USDC.</div>
              </div>

              <RangeControl
                label="2b. Rescue Trigger"
                name="triggerHfBps"
                min={10200}
                max={15000}
                step={100}
                value={triggerHfBps}
                displayValue={
                  previewTriggerEthPrice > 0
                    ? `${formatHf(triggerHfBps)} (ETH <= ${formatUsd(previewTriggerEthPrice)})`
                    : formatHf(triggerHfBps)
                }
                hint="As soon as ETH drops to this price, CushionFi automatically pays down part of your loan."
                onChange={(nextTrigger) => {
                  setTriggerHfBps(nextTrigger);
                  if (targetHfBps <= nextTrigger) {
                    setTargetHfBps(Math.min(18000, nextTrigger + 500));
                  }
                }}
              />

              <div className="rounded-xl border border-(--border) bg-(--elevated) p-3.5 text-xs space-y-1">
                <p className="font-semibold">What happens if ETH drops 15%?</p>
                <p className="text-(--muted)">
                  {stressPreview.triggered
                    ? `CushionFi automatically uses ${formatUsd(stressPreview.repayUsdc)} from your cushion (+${formatUsd(stressPreview.feeUsdc)} fee) to keep your ETH safe, saving ~${formatUsd(stressPreview.liquidationPenaltySavedUsd)} in liquidation penalties.`
                    : `Your loan stays safe (${formatHf(stressPreview.currentHfBps)}) — zero cushion spent, continues earning yield.`}
                </p>
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="text-xs font-medium underline text-(--muted) hover:cursor-pointer hover:text-foreground"
                >
                  {showAdvanced ? "Hide advanced settings" : "Advanced settings (Target HF, Gas, Cooldown)"}
                </button>
              </div>

              {showAdvanced && (
                <div className="space-y-3 rounded-xl border border-(--border) bg-(--elevated) p-3.5">
                  <RangeControl
                    label="Target Safety Score After Rescue"
                    name="targetHfBps"
                    min={10700}
                    max={18000}
                    step={100}
                    value={targetHfBps}
                    displayValue={formatHf(targetHfBps)}
                    hint="Higher target withdraws more cushion per rescue to give you extra breathing room."
                    onChange={(nextTarget) => setTargetHfBps(Math.max(triggerHfBps + 500, nextTarget))}
                  />

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor={gasId} className="block text-xs font-medium">
                        Auto-Rescue Gas Credit (ETH)
                      </label>
                      <input
                        id={gasId}
                        name="gasEth"
                        type="text"
                        inputMode="decimal"
                        required
                        pattern="^\d+(\.\d{1,18})?$"
                        value={gasInput}
                        onChange={(e) => setGasInput(e.target.value)}
                        className="cf-input font-mono text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={cooldownId} className="block text-xs font-medium">
                        Cooldown Between Rescues (sec)
                      </label>
                      <input
                        id={cooldownId}
                        name="cooldownSeconds"
                        type="text"
                        inputMode="numeric"
                        required
                        pattern="^(1\d|[2-9]\d|\d{3,})$"
                        value={cooldownSeconds}
                        onChange={(e) => setCooldownSeconds(e.target.value)}
                        className="cf-input font-mono text-sm"
                      />
                    </div>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isTxPending || (liveMode && !isConnected)}
                className="w-full rounded-xl bg-(--brand) px-4 py-3 text-sm font-semibold text-(--brand-contrast) hover:cursor-pointer disabled:opacity-50 disabled:hover:cursor-not-allowed"
              >
                {liveMode ? "Turn On Auto-Protection" : "Activate Sandbox Protection"}
              </button>
            </form>
          </section>
        </div>

        {/* STEP 3 */}
        <section id="step-3" className="cf-card p-6 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-(--brand)">
                Step 3 of 3
              </span>
              <h2 className="text-lg font-semibold">Test a Market Crash & Watch the Auto-Rescue</h2>
              <p className="text-xs text-(--muted)">
                Simulate an ETH price drop. Reactive Omni catches it in ~1 second and triggers your USDC cushion automatically.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isTxPending || (liveMode && !isConnected)}
                onClick={() => handlePriceDrop(1100)}
                className="rounded-xl border border-(--status-danger) bg-(--elevated) px-4 py-2.5 text-xs font-semibold text-(--status-danger) hover:cursor-pointer disabled:opacity-50 disabled:hover:cursor-not-allowed"
              >
                Drop ETH -11%
              </button>
              <button
                type="button"
                disabled={isTxPending || (liveMode && !isConnected)}
                onClick={() => handlePriceDrop(2000)}
                className="rounded-xl bg-(--status-danger) px-4 py-2.5 text-xs font-semibold text-white hover:cursor-pointer disabled:opacity-50 disabled:hover:cursor-not-allowed"
              >
                Drop ETH -20%
              </button>
              <button
                type="button"
                disabled={isTxPending || (liveMode && !isConnected)}
                onClick={handleResetOrSyncPrice}
                className="rounded-xl border border-(--border) bg-(--elevated) px-4 py-2.5 text-xs font-medium hover:cursor-pointer disabled:opacity-50 disabled:hover:cursor-not-allowed"
              >
                {liveMode ? "Reset to Live ETH Price" : "Reset Demo"}
              </button>
            </div>
          </div>

          {/* Visual 3-Stage Loop */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            {[
              { step: 1, title: "1. ETH Price Drops", sub: "Market crash event emitted" },
              { step: 2, title: "2. Reactive Omni (~1s)", sub: "Detects danger & sends rescue" },
              { step: 3, title: "3. Loan Saved", sub: "USDC cushion repays debt" },
            ].map((item) => {
              const active = lastPipelineStage >= item.step;
              return (
                <div
                  key={item.step}
                  className="rounded-xl border p-3.5 transition-colors"
                  style={{
                    borderColor: active ? "var(--brand)" : "var(--border)",
                    backgroundColor: active
                      ? "color-mix(in oklab, var(--brand) 12%, var(--elevated))"
                      : "var(--elevated)",
                  }}
                >
                  <p className="font-semibold">{item.title}</p>
                  <p className="text-(--muted)">{item.sub}</p>
                </div>
              );
            })}
          </div>

          {/* Activity Feed */}
          <div className="space-y-2.5">
            {timeline.length === 0 ? (
              <p className="rounded-xl border border-dashed border-(--border) p-5 text-center text-xs text-(--muted)">
                No crashes simulated yet. Click &ldquo;Drop ETH -11%&rdquo; or &ldquo;Drop ETH -20%&rdquo; above to see your cushion rescue the loan.
              </p>
            ) : (
              timeline.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-(--border) bg-(--elevated) p-3.5 text-sm space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-(--brand)">{item.stage}</span>
                    <span className="font-mono text-(--muted)">{item.timestamp}</span>
                  </div>
                  <p className="text-xs">{item.summary}</p>
                  {item.explorerUrl && item.txHash && (
                    <a
                      href={item.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block font-mono text-xs underline text-(--brand)"
                    >
                      View Transaction ({item.txHash.slice(0, 12)}...)
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
