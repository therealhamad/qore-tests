import type { HardhatUserConfig } from "hardhat/types/config";
import { defineConfig } from "hardhat/config";
import hardhatToolboxMochaEthersPlugin from "@nomicfoundation/hardhat-toolbox-mocha-ethers";

const config: HardhatUserConfig = defineConfig({
  plugins: [hardhatToolboxMochaEthersPlugin],
  solidity: {
    version: "0.8.28",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
    },
  },
  networks: {
    qorechain: {
      type: "http",
      chainId: 9800,
      url: process.env.QORE_EVM_RPC_URL ?? "https://evm-testnet.qore.host",
      // Accounts are injected per-script via viem/hardhat keystore-free env handling.
      accounts: process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [],
    },
  },
});

export default config;
