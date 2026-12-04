import Link from 'next/link';
import { Logo } from '@/components/Logo';

// What the terminal needs before it can show anything. Values are never printed, only whether
// each variable is set.
const VARIABLES: [name: string, what: string][] = [
  ['RPC_URL', 'JSON-RPC endpoint of the chain the hook is deployed on. It stays on the server.'],
  ['CHAIN_ID', 'The chain id. Defaults to 11155111, Sepolia.'],
  ['VISE_HOOK_ADDRESS', 'The ViseHook address, written by the deploy script.'],
  ['VISE_POOL_ID', 'The pool id, written by the seeding script.'],
  ['ENS_POOL_NAME', 'A pool name whose text records replace the two values above.'],
  ['SWAP_ROUTER_ADDRESS', 'The test swap router, used by the price-shock control.'],
  ['DEPLOY_BLOCK', 'The block the hook was deployed in. The activity scan starts there.'],
  ['AGENT_PRIVATE_KEY', 'A funded testnet key for the server-side hedging agent.'],
  ['PUBLIC_RPC_URL', 'An RPC the browser may use for receipts. Visitors can read it: no secret keys.'],
];

const STEPS: [what: string, command: string][] = [
  // Sepolia needs --hardfork amsterdam, or forge under-estimates the hook deployment's gas.
  ['Deploy the hook, the mock tokens and the test routers.', 'forge script script/01_MineAndDeploy.s.sol --rpc-url $RPC_URL --private-key $DEPLOYER_PRIVATE_KEY --broadcast --hardfork amsterdam'],
  ['Allowlist the pool, initialize it and seed four slots.', 'forge script script/02_InitAndSeedPool.s.sol --rpc-url $RPC_URL --private-key $DEPLOYER_PRIVATE_KEY --broadcast --hardfork amsterdam'],
  ['Copy the addresses the scripts wrote into .env at the repository root, add RPC_URL, and restart.', 'cat contracts/deployments/11155111.env >> .env'],
];

/** Shown instead of the terminal while required configuration is missing. Nothing is simulated. */
export function Setup({ missing, invalid }: { missing: string[]; invalid: string[] }) {
  return (
    <div className="min-h-dvh text-sm">
      <header className="flex h-14 items-center gap-5 border-b border-line px-4 sm:px-6">
        <Link href="/" aria-label="Vise, back to the overview">
          <Logo tone="dark" width={92} />
        </Link>
        <span className="label text-oat-3">Terminal / not configured</span>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
        <h1 className="display text-[2.25rem]">The terminal is not configured yet.</h1>
        <p className="mt-4 max-w-[62ch] leading-6 text-oat-2">
          It shows live chain state and nothing else, so it needs an RPC endpoint and a deployed hook before it can draw a
          single bar. Set the variables marked missing, then restart the server.
        </p>

        <h2 className="label mt-12 text-oat-2">Environment</h2>
        <dl className="mt-3 border-b border-line">
          {VARIABLES.map(([name, what]) => {
            const problem = invalid.find((message) => message.startsWith(name));
            const state = problem ? 'invalid' : missing.includes(name) ? 'missing' : process.env[name]?.trim() ? 'set' : 'optional';
            return (
              <div key={name} className="grid gap-x-6 gap-y-1 border-t border-line py-3 sm:grid-cols-[13rem_minmax(0,1fr)_7.5rem]">
                <dt className="num text-[0.8125rem] text-oat">{name}</dt>
                <dd className="text-[0.8125rem] leading-5 text-oat-2">{problem ?? what}</dd>
                <dd
                  className={`label sm:text-right ${state === 'invalid' ? 'text-danger' : state === 'missing' ? 'text-clamped' : state === 'set' ? 'text-itm' : 'text-oat-3'}`}
                >
                  {state === 'optional' ? 'Optional' : state}
                </dd>
              </div>
            );
          })}
        </dl>

        <h2 className="label mt-12 text-oat-2">From an empty chain</h2>
        <ol className="mt-3 border-b border-line">
          {STEPS.map(([what, command], index) => (
            <li key={command} className="grid gap-x-6 gap-y-2 border-t border-line py-4 sm:grid-cols-[2rem_minmax(0,1fr)]">
              <span className="num text-[0.8125rem] text-oat-3">{index + 1}</span>
              <div className="min-w-0">
                <p className="text-[0.8125rem] leading-5 text-oat">{what}</p>
                <pre className="num mt-2 overflow-x-auto border border-line bg-surface px-3 py-2.5 text-xs leading-5 text-oat-2">
                  <code>{command}</code>
                </pre>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-[0.8125rem] leading-5 text-oat-3">
          Run the two forge commands from <code className="num text-oat-2">contracts/</code>. The README covers a local anvil chain and Sepolia step by step.
        </p>
      </main>
    </div>
  );
}
