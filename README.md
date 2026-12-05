# CushionFi

I implemented CushionFi as a yield-bearing collateral protection protocol built on Reactive Omni and Base Sepolia for the Reactive Omni Buildathon. Instead of waiting for liquidation penalties (5% to 10%) or closing leveraged positions at market bottoms, users park idle Circle USDC in an ERC-4626 reserve vault that earns yield and dispatches partial debt repayments in ~1s when their Health Factor enters a user-defined danger zone.

## Project Structure

- `src/`: Next.js (TypeScript) + Tailwind CSS + `wagmi` + `viem` web application (`/`, `/app`, `/how-it-works`).
- `public/`: Static assets including `logo.jfif`.
- `contracts/`: Foundry smart contracts, tests, and deployment scripts.
  - `contracts/src/reactive/BufferReactive.sol`: Deployed on Reactive Lasna (`5318007`). Subscribes to `PriceUpdated` and `PositionConfigured` logs via the Reactive Omni System Contract (`0x8888888888888888888888888888888888888888`), mirrors user position state, enforces `block.timestamp` cooldowns for 200ms L2 block safety, computes exact repayment deltas, and requests callbacks via `requestCallbackV_1_0`.
  - `contracts/src/destination/BufferVault.sol`: Deployed on Base Sepolia (`84532`). Inherits `AbstractCallback` to authenticate callbacks from the official Callback Proxy (`0xa6eA49Ed671B8a4dfCDd34E36b7a75Ac79B8A5a6`), manages prepaid callback gas via `depositTo`, pulls minimal USDC from `YieldVault`, charges a 0.8% rescue fee to `treasury`, and repays debt through `ILendingAdapter`.
  - `contracts/src/destination/LendingMarket.sol`: WETH-collateralized Circle USDC lending market on Base Sepolia implementing `ILendingAdapter`.
  - `contracts/src/destination/YieldVault.sol`: ERC-4626 reserve vault (`cfyUSDC`) holding Circle USDC and retaining a 10% spread on distributed yield.
  - `contracts/src/destination/PriceOracleAdapter.sol`: Reads Chainlink ETH/USD (`0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1`) on Base Sepolia and provides controlled stress-drop simulation for testnet demos.

## Local Verification

```bash
# Smart contracts
cd contracts
forge test -vvv

# Web interface (from project root)
cd ..
bun install
bun run lint
bun run build
bun run dev
```

## Deployed Testnet Addresses

- `BufferReactive` (Reactive Lasna `5318007`): `0x9B2022453044e51270cb886757cA0b6B99cd3Ba2`
- `PriceOracleAdapter` (Base Sepolia `84532`): `0x0407863bDB378A4761cF4DBf6ff47ddb2DB14cC6`
- `YieldVault` (Base Sepolia `84532`): `0x12961793eC447Fe7eAC332AF130998dE1788a0cD`
- `LendingMarket` (Base Sepolia `84532`): `0x5dC23d15AF5fc6BE0d4b982f8610b2fdAcE43870`
- `BufferVault` (Base Sepolia `84532`): `0xA1921De62C6B6578f831Fa13cc32e42714211b29`
