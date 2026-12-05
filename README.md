# CushionFi

I implemented CushionFi as a yield-bearing collateral protection protocol built on Reactive Omni and Base Sepolia for the Reactive Omni Buildathon. Instead of waiting for liquidation penalties (5% to 10%) or closing leveraged positions at market bottoms, users park idle Circle USDC in an ERC-4626 reserve vault that earns yield and dispatches partial debt repayments in ~1s when their Health Factor enters a user-defined danger zone.

## Project Structure

- `src/`: Next.js (TypeScript) + Tailwind CSS + `wagmi` + `viem` web application (`/`, `/app`, `/how-it-works`).
- `public/`: Static assets including `logo.jfif`.
- `contracts/`: Foundry smart contracts, tests, and deployment scripts.
  - `contracts/src/reactive/BufferReactive.sol`: Deployed on Reactive Lasna (`5318007`). Subscribes to `PriceUpdated` and `PositionConfigured` logs via the Reactive Omni System Contract (`0x8888888888888888888888888888888888888888`), mirrors user position state, enforces `block.timestamp` cooldowns for 200ms L2 block safety, computes exact repayment deltas, and requests callbacks via `requestCallbackV_1_0`.
  - `contracts/src/destination/BufferVault.sol`: Deployed on Base Sepolia (`84532`). Inherits `AbstractCallback` to authenticate callbacks from the official Callback Proxy (`0x476F44b11F5C942c58f4c8E3d0300E5710743585`), manages prepaid callback gas via `depositTo`, pulls minimal USDC from `YieldVault`, charges a 0.8% rescue fee to `treasury`, and repays debt through `ILendingAdapter`.
  - `contracts/src/destination/LendingMarket.sol`: WETH-collateralized Circle USDC lending market on Base Sepolia implementing `ILendingAdapter`.
  - `contracts/src/destination/YieldVault.sol`: ERC-4626 reserve vault (`cfyUSDC`) holding Circle USDC and retaining a 10% spread on distributed yield.
  - `contracts/src/destination/PriceOracleAdapter.sol`: Reads Chainlink ETH/USD (`0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1`) on Base Sepolia and provides controlled stress-drop simulation for testnet demos.

## Revenue Model & Mainnet Path

I designed CushionFi so revenue is captured automatically on-chain from day one rather than relying on token emissions. Both fee streams route directly to the protocol `treasury` address:

1. **Rescue Fee (0.8% per rescue):** Every time `BufferVault` executes a partial repayment via Reactive Omni (`rescueFeeBps = 80`, hard-capped at `3%`), it transfers `0.8%` of the repaid USDC amount to `treasury`. Borrowers gladly pay this because avoiding a `5%–10%` liquidation penalty and keeping `100%` of their WETH collateral saves them roughly `90%` of what liquidation would cost.
2. **Yield Spread (10% on idle reserves):** While markets are calm and no rescue is needed, `YieldVault` (`cfyUSDC`) retains `10%` of distributed ERC-4626 yield (`yieldSpreadBps = 1000`, hard-capped at `30%`) for `treasury`. This creates steady recurring revenue even during sideways markets.
3. **Prepaid Callback Gas Solvency:** Users pre-fund callback gas (`MIN_GAS_CREDIT_WEI = 0.0005 ether`) when activating protection, and `BufferVault` debits `RESCUE_GAS_DEBIT_WEI = 0.0003 ether` per rescue so gas costs on Base and Reactive never erode protocol fees.

### Illustrative Mainnet Unit Economics

- With `$1,000,000` in USDC reserves earning `6%` APY (`$60,000/year` gross yield), the `10%` yield spread generates `$6,000/year` in passive protocol revenue with zero market crashes.
- During a volatile month with `$500,000` in cumulative rescue repayments, the `0.8%` rescue fee generates an extra `$4,000` while saving borrowers approximately `$40,000` in liquidation penalties.

### Deploying to Mainnet

Because `BufferVault` interacts with lending protocols through `ILendingAdapter`, I do not need to bootstrap lending liquidity from scratch for mainnet. After the buildathon, I plan to:

1. Implement `AaveV3Adapter` and `MorphoBlueAdapter` using `ILendingAdapter` so users can protect existing live positions on Base Mainnet (`8453`) and Reactive Mainnet (`1597`).
2. Route `YieldVault` deposits into audited Base Mainnet money markets for native on-chain APY.
3. Partner with leveraged vaults and DeFi frontends (B2B2C) to embed one-click liquidation protection with a revenue share on rescue fees.

## Local Verification

```bash
# Smart contracts
cd contracts
forge test -vvv

# Web interface
cd ..
bun install
bun run lint
bun run build
bun run dev
```

## Deployed Testnet Addresses

- `BufferReactive` (Reactive Lasna `5318007`): `0x9B2022453044e51270cb886757cA0b6B99cd3Ba2`
- `PriceOracleAdapter` (Base Sepolia `84532`): `0x55DE092c92082f1bD8CcA68bd3351F19b60888F5`
- `YieldVault` (Base Sepolia `84532`): `0x69c3296bAe836B69428255b739aF44A3dd330826`
- `LendingMarket` (Base Sepolia `84532`): `0xfB73253584BcF2393519bE16b55D47D7151E276f`
- `BufferVault` (Base Sepolia `84532`): `0x8aBb16992e1bbccb3dE9fCF3955c473668c65cEa`
