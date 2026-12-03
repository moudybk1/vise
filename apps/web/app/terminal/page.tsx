import type { Metadata } from 'next';
import { Providers } from '@/components/Providers';
import { Setup } from '@/components/terminal/Setup';
import { Terminal } from '@/components/terminal/Terminal';
import { getSetup } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Terminal' };

export default function TerminalPage() {
  const setup = getSetup();
  if (!setup.ok) return <Setup missing={setup.missing} invalid={setup.invalid} />;
  const { chainId, publicRpcUrl } = setup.config;
  return (
    <Providers chainId={chainId} publicRpcUrl={publicRpcUrl}>
      <Terminal chainId={chainId} />
    </Providers>
  );
}
