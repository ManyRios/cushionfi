import { defineChain } from "viem";
import { base, baseSepolia } from "wagmi/chains";

export const reactiveLasna = defineChain({
  id: 5318007,
  name: "Reactive Lasna",
  nativeCurrency: {
    name: "lREACT",
    symbol: "lREACT",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://lasna-rpc.rnk.dev/"],
    },
  },
  blockExplorers: {
    default: {
      name: "ReactScan",
      url: "https://lasna.reactscan.net",
    },
  },
  testnet: true,
});

export const reactiveMainnet = defineChain({
  id: 1597,
  name: "Reactive Mainnet",
  nativeCurrency: {
    name: "REACT",
    symbol: "REACT",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://mainnet-rpc.rnk.dev/"],
    },
  },
  blockExplorers: {
    default: {
      name: "ReactScan",
      url: "https://reactscan.net",
    },
  },
  testnet: false,
});

export const SUPPORTED_CHAINS = [baseSepolia, reactiveLasna, base, reactiveMainnet] as const;

export const NETWORK_OPTIONS = [
  { id: baseSepolia.id, label: "Testnet: Base Sepolia", environment: "testnet" as const },
  { id: reactiveLasna.id, label: "Testnet: Reactive Lasna", environment: "testnet" as const },
  { id: base.id, label: "Mainnet: Base", environment: "mainnet" as const },
  { id: reactiveMainnet.id, label: "Mainnet: Reactive", environment: "mainnet" as const },
] as const;

export const BASE_SEPOLIA_TOKENS = {
  weth: "0x4200000000000000000000000000000000000006" as `0x${string}`,
  usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as `0x${string}`,
  chainlinkEthUsd: "0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1" as `0x${string}`,
  callbackProxy: "0xa6eA49Ed671B8a4dfCDd34E36b7a75Ac79B8A5a6" as `0x${string}`,
  reactiveSystem: "0x8888888888888888888888888888888888888888" as `0x${string}`,
};

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as `0x${string}`;

export const DEPLOYED_ADDRESSES = {
  oracle: (process.env.NEXT_PUBLIC_ORACLE_ADDRESS ?? ZERO_ADDRESS) as `0x${string}`,
  yieldVault: (process.env.NEXT_PUBLIC_YIELD_VAULT_ADDRESS ?? ZERO_ADDRESS) as `0x${string}`,
  lendingMarket: (process.env.NEXT_PUBLIC_LENDING_MARKET_ADDRESS ?? ZERO_ADDRESS) as `0x${string}`,
  bufferVault: (process.env.NEXT_PUBLIC_BUFFER_VAULT_ADDRESS ?? ZERO_ADDRESS) as `0x${string}`,
  bufferReactive: (process.env.NEXT_PUBLIC_BUFFER_REACTIVE_ADDRESS ?? ZERO_ADDRESS) as `0x${string}`,
};

export function hasLiveContracts(): boolean {
  return (
    DEPLOYED_ADDRESSES.oracle !== ZERO_ADDRESS &&
    DEPLOYED_ADDRESSES.lendingMarket !== ZERO_ADDRESS &&
    DEPLOYED_ADDRESSES.bufferVault !== ZERO_ADDRESS
  );
}

export const ERC20_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
] as const;

export const WETH_ABI = [
  ...ERC20_ABI,
  {
    type: "function",
    name: "deposit",
    stateMutability: "payable",
    inputs: [],
    outputs: [],
  },
] as const;

export const ORACLE_ABI = [
  {
    type: "function",
    name: "currentPrice",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "stressMode",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "simulatePriceDrop",
    stateMutability: "nonpayable",
    inputs: [{ name: "dropBps", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "syncChainlinkPrice",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "event",
    name: "PriceUpdated",
    inputs: [
      { name: "asset", type: "address", indexed: true },
      { name: "oldPrice", type: "uint256", indexed: false },
      { name: "newPrice", type: "uint256", indexed: false },
      { name: "timestamp", type: "uint256", indexed: false },
      { name: "isSimulated", type: "bool", indexed: false },
    ],
  },
] as const;

export const LENDING_MARKET_ABI = [
  {
    type: "function",
    name: "getPosition",
    stateMutability: "view",
    inputs: [{ name: "user", type: "address" }],
    outputs: [
      { name: "collateralAmount", type: "uint256" },
      { name: "debtAmount", type: "uint256" },
      { name: "liqThresholdBps", type: "uint256" },
      { name: "healthFactorBps", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "depositCollateral",
    stateMutability: "nonpayable",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "borrow",
    stateMutability: "nonpayable",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "repay",
    stateMutability: "nonpayable",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [{ type: "uint256" }],
  },
] as const;

export const BUFFER_VAULT_ABI = [
  {
    type: "function",
    name: "buffers",
    stateMutability: "view",
    inputs: [{ name: "user", type: "address" }],
    outputs: [
      { name: "yieldShares", type: "uint256" },
      { name: "maxRescueUsdc", type: "uint256" },
      { name: "lastRescueAt", type: "uint256" },
      { name: "gasCreditWei", type: "uint256" },
      { name: "triggerHfBps", type: "uint16" },
      { name: "targetHfBps", type: "uint16" },
      { name: "cooldownSeconds", type: "uint32" },
      { name: "active", type: "bool" },
    ],
  },
  {
    type: "function",
    name: "getUserReserveUsdc",
    stateMutability: "view",
    inputs: [{ name: "user", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "totalRescuedUsdc",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "totalFeesEarnedUsdc",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "totalRescuesCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "getProxyDebt",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "configureAndDeposit",
    stateMutability: "payable",
    inputs: [
      { name: "usdcAmount", type: "uint256" },
      { name: "triggerHfBps", type: "uint16" },
      { name: "targetHfBps", type: "uint16" },
      { name: "cooldownSeconds", type: "uint32" },
      { name: "maxRescueUsdc", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "withdrawReserve",
    stateMutability: "nonpayable",
    inputs: [{ name: "usdcAmount", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "syncPosition",
    stateMutability: "nonpayable",
    inputs: [{ name: "user", type: "address" }],
    outputs: [],
  },
  {
    type: "event",
    name: "RescueExecuted",
    inputs: [
      { name: "user", type: "address", indexed: true },
      { name: "repayAmount", type: "uint256", indexed: false },
      { name: "feeCharged", type: "uint256", indexed: false },
      { name: "newHealthFactorBps", type: "uint256", indexed: false },
      { name: "observedPrice", type: "uint256", indexed: false },
      { name: "timestamp", type: "uint256", indexed: false },
    ],
  },
] as const;
