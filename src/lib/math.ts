export type HfStatus = "healthy" | "watch" | "danger" | "liquidatable";

export const BPS_DENOMINATOR = 10_000;
export const LIQ_THRESHOLD_BPS = 8000;
export const RESCUE_FEE_BPS = 80;
export const YIELD_SPREAD_BPS = 1000;

export function computeHealthFactorBps(
  collateralWeth: number,
  ethPriceUsd: number,
  debtUsdc: number,
  liqThresholdBps = LIQ_THRESHOLD_BPS,
): number {
  if (debtUsdc <= 0) return 99_999;
  const collateralUsd = collateralWeth * ethPriceUsd;
  return Math.round(((collateralUsd * liqThresholdBps) / debtUsdc));
}

export function classifyHealthFactor(hfBps: number, triggerHfBps: number): {
  status: HfStatus;
  label: string;
} {
  if (hfBps < BPS_DENOMINATOR) {
    return { status: "liquidatable", label: "Liquidatable (< 1.00x)" };
  }
  if (hfBps <= triggerHfBps) {
    return { status: "danger", label: "Trigger Zone" };
  }
  if (hfBps <= triggerHfBps + 800) {
    return { status: "watch", label: "Watch" };
  }
  return { status: "healthy", label: "Healthy" };
}

export function computeRescuePlan(params: {
  collateralWeth: number;
  ethPriceUsd: number;
  debtUsdc: number;
  reserveUsdc: number;
  triggerHfBps: number;
  targetHfBps: number;
  liqThresholdBps?: number;
}) {
  const liqThresholdBps = params.liqThresholdBps ?? LIQ_THRESHOLD_BPS;
  const currentHfBps = computeHealthFactorBps(
    params.collateralWeth,
    params.ethPriceUsd,
    params.debtUsdc,
    liqThresholdBps,
  );

  if (params.debtUsdc <= 0 || currentHfBps > params.triggerHfBps) {
    return {
      triggered: false,
      currentHfBps,
      repayUsdc: 0,
      feeUsdc: 0,
      newDebtUsdc: params.debtUsdc,
      newReserveUsdc: params.reserveUsdc,
      newHfBps: currentHfBps,
      liquidationPenaltySavedUsd: 0,
    };
  }

  const collateralUsd = params.collateralWeth * params.ethPriceUsd;
  const targetDebtUsdc = (collateralUsd * liqThresholdBps) / params.targetHfBps;
  let repayUsdc = Math.max(0, params.debtUsdc - targetDebtUsdc);
  let feeUsdc = (repayUsdc * RESCUE_FEE_BPS) / BPS_DENOMINATOR;

  if (repayUsdc + feeUsdc > params.reserveUsdc) {
    repayUsdc = (params.reserveUsdc * BPS_DENOMINATOR) / (BPS_DENOMINATOR + RESCUE_FEE_BPS);
    feeUsdc = params.reserveUsdc - repayUsdc;
  }

  const newDebtUsdc = Math.max(0, params.debtUsdc - repayUsdc);
  const newReserveUsdc = Math.max(0, params.reserveUsdc - repayUsdc - feeUsdc);
  const newHfBps = computeHealthFactorBps(
    params.collateralWeth,
    params.ethPriceUsd,
    newDebtUsdc,
    liqThresholdBps,
  );

  // Estimate avoided 8% penalty on debt covered in a full liquidation event.
  const liquidationPenaltySavedUsd = params.debtUsdc * 0.08;

  return {
    triggered: repayUsdc > 0,
    currentHfBps,
    repayUsdc,
    feeUsdc,
    newDebtUsdc,
    newReserveUsdc,
    newHfBps,
    liquidationPenaltySavedUsd,
  };
}

export function formatHf(hfBps: number): string {
  if (hfBps >= 99_999) return "No debt";
  return `${(hfBps / BPS_DENOMINATOR).toFixed(2)}x`;
}

export function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
