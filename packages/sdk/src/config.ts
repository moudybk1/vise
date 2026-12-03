import { isAddress, isHex, size, type Address, type Hex } from 'viem';

export type ViseConfig = {
  chainId: number;
  /** Server-side RPC endpoints, primary first. May contain API keys: never sent to the browser. */
  rpcUrls: string[];
  /** Optional RPC the browser may use for wallet reads. */
  publicRpcUrl: string | null;
  hookAddress: Address | null;
  poolId: Hex | null;
  /** v4-core PoolSwapTest used by the demo price shock. */
  swapRouter: Address | null;
  /** Block the hook was deployed in: the activity feed never scans below it. */
  deployBlock: bigint;
  ensPoolName: string | null;
  ensAgentName: string | null;
  ensRpcUrl: string | null;
  ensChainId: number;
  ensUniversalResolver: Address | null;
  /** Spending cap used when the agent's ENS name has no `agent.maxPremiumUsd` record. */
  agentMaxPremiumUsd: number;
};

export type ConfigResult =
  | { ok: true; config: ViseConfig }
  | { ok: false; missing: string[]; invalid: string[] };

type Env = Record<string, string | undefined>;

/** Reads and validates the environment. Nothing is defaulted that would point at a real deployment. */
export function loadConfig(env: Env): ConfigResult {
  const get = (name: string) => env[name]?.trim() || null;
  const missing: string[] = [];
  const invalid: string[] = [];

  const address = (name: string): Address | null => {
    const value = get(name);
    if (value && !isAddress(value)) invalid.push(`${name} is not an address`);
    return value && isAddress(value) ? value : null;
  };
  const integer = (name: string, fallback: number): number => {
    const value = get(name);
    if (!value) return fallback;
    if (!/^\d+$/.test(value)) invalid.push(`${name} is not a whole number`);
    return Number(value);
  };

  const rpcUrls = [get('RPC_URL'), get('RPC_URL_FALLBACK')].filter((url): url is string => url !== null);
  if (!get('RPC_URL')) missing.push('RPC_URL');
  for (const name of ['RPC_URL', 'RPC_URL_FALLBACK', 'PUBLIC_RPC_URL', 'ENS_RPC_URL']) {
    const value = get(name);
    if (value && !/^https?:\/\//.test(value)) invalid.push(`${name} must start with http:// or https://`);
  }

  const hookAddress = address('VISE_HOOK_ADDRESS');
  const poolIdRaw = get('VISE_POOL_ID');
  const poolIdValid = poolIdRaw !== null && isHex(poolIdRaw) && size(poolIdRaw) === 32;
  if (poolIdRaw && !poolIdValid) invalid.push('VISE_POOL_ID is not a 32-byte hex value');
  const ensPoolName = get('ENS_POOL_NAME');
  // Without an ENS name to resolve, the hook and pool must be given directly.
  if (!ensPoolName) {
    if (!hookAddress) missing.push('VISE_HOOK_ADDRESS');
    if (!poolIdRaw) missing.push('VISE_POOL_ID');
  }

  const cap = get('AGENT_MAX_PREMIUM_USD');
  if (cap && !(Number(cap) > 0)) invalid.push('AGENT_MAX_PREMIUM_USD is not a positive number');

  const config: ViseConfig = {
    chainId: integer('CHAIN_ID', 11155111),
    rpcUrls,
    publicRpcUrl: get('PUBLIC_RPC_URL'),
    hookAddress,
    poolId: poolIdValid ? (poolIdRaw as Hex) : null,
    swapRouter: address('SWAP_ROUTER_ADDRESS'),
    deployBlock: BigInt(integer('DEPLOY_BLOCK', 0)),
    ensPoolName,
    ensAgentName: get('ENS_AGENT_NAME'),
    ensRpcUrl: get('ENS_RPC_URL'),
    ensChainId: integer('ENS_CHAIN_ID', 11155111),
    ensUniversalResolver: address('ENS_UNIVERSAL_RESOLVER'),
    agentMaxPremiumUsd: cap ? Number(cap) : 250,
  };

  if (missing.length > 0 || invalid.length > 0) return { ok: false, missing, invalid };
  return { ok: true, config };
}
