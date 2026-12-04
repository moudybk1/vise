'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { chainFor } from '@vise-protocol/sdk';
import { useState } from 'react';
import { http } from 'viem';
import { WagmiProvider, createConfig } from 'wagmi';
import { injected, mock } from 'wagmi/connectors';

// anvil's well-known unlocked development accounts. Offered only on chain 31337, so the whole
// lifecycle can be walked locally without a browser wallet.
const ANVIL_ACCOUNTS = [
  '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
  '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
] as const;

type Props = { chainId: number; publicRpcUrl: string | null; children: React.ReactNode };

export function Providers({ chainId, publicRpcUrl, children }: Props) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
  );
  const [config] = useState(() => {
    // PUBLIC_RPC_URL replaces the chain's default endpoint, so receipts and the anvil connector's
    // eth_sendTransaction (it always posts to the chain's default URL) reach the same node.
    const known = chainFor(chainId);
    const chain = publicRpcUrl ? { ...known, rpcUrls: { default: { http: [publicRpcUrl] } } } : known;
    return createConfig({
      chains: [chain],
      connectors: [injected(), ...(chainId === 31337 ? [mock({ accounts: ANVIL_ACCOUNTS })] : [])],
      // Without PUBLIC_RPC_URL the chain's default public endpoint is used for receipts.
      transports: { [chain.id]: http() },
      // anvil mines every second; public testnets every twelve.
      pollingInterval: chainId === 31337 ? 1_000 : 4_000,
      ssr: true,
    });
  });
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
