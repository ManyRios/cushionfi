import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { base, baseSepolia } from "wagmi/chains";
import { reactiveLasna, reactiveMainnet } from "./contracts";

export const wagmiConfig = createConfig({
  chains: [baseSepolia, reactiveLasna, base, reactiveMainnet],
  connectors: [injected()],
  transports: {
    [baseSepolia.id]: http(
      process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org",
    ),
    [reactiveLasna.id]: http(
      process.env.NEXT_PUBLIC_REACTIVE_LASNA_RPC_URL ?? "https://lasna-rpc.rnk.dev/",
    ),
    [base.id]: http("https://mainnet.base.org"),
    [reactiveMainnet.id]: http("https://mainnet-rpc.rnk.dev/"),
  },
  ssr: true,
});
