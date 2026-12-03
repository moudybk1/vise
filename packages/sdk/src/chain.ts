import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  defineChain,
  fallback,
  http,
  isAddress,
  isHex,
  parseAbi,
  size,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from 'viem';
import { baseSepolia, foundry, mainnet, sepolia, unichainSepolia } from 'viem/chains';
import { normalize } from 'viem/ens';
import type { ViseConfig } from './config.ts';
import type { EnsRecords } from './types.ts';

/** An error with a stable code and the HTTP status the REST API answers with. */
export class ViseError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'ViseError';
    this.code = code;
    this.status = status;
  }
}

const REVERTS: Record<string, [code: string, status: number, message: string]> = {
  SlotNotOutOfRange: ['SLOT_NOT_OOR', 400, 'The slot is in range at the current tick, so it cannot back an option.'],
  SlotAlreadyLocked: ['SLOT_ALREADY_LOCKED', 409, 'An active option already holds this slot.'],
  SlotNotAvailable: ['SLOT_NOT_AVAILABLE', 409, 'The slot does not exist or has been closed.'],
  InvalidDuration: ['INVALID_DURATION', 422, "The duration is outside the pool's allowed range."],
  PremiumExceedsMax: ['PREMIUM_EXCEEDS_MAX', 422, 'The premium is now higher than the maximum given.'],
  EntryPaused: ['ENTRY_PAUSED', 409, 'New deposits and purchases are paused. Exits and settlement still work.'],
  OptionNotActive: ['OPTION_NOT_ACTIVE', 409, 'The option is already settled or does not exist.'],
  OptionNotExpired: ['OPTION_NOT_EXPIRED', 409, 'The option has not reached its expiry yet.'],
  SlotLockedUntil: ['SLOT_LOCKED', 409, 'An active option holds this slot. It can be withdrawn after the option settles.'],
  NotSlotOwner: ['NOT_SLOT_OWNER', 403, 'Only the LP who deposited this slot can withdraw it.'],
  NothingToClaim: ['NOTHING_TO_CLAIM', 409, 'There is nothing to claim.'],
  SlotBelowMinNotional: ['SLOT_BELOW_MIN_NOTIONAL', 422, "The deposit is below the pool's minimum slot size."],
  ZeroLiquidity: ['ZERO_LIQUIDITY', 422, 'The amount is too small to add any liquidity to this range.'],
  InvalidTickRange: ['INVALID_TICK_RANGE', 422, 'The tick range is not valid for this pool.'],
  PoolNotInitialized: ['POOL_NOT_FOUND', 404, 'The pool is not initialized on this hook.'],
  // Solady ERC-20 and SafeTransferLib
  InsufficientBalance: ['INSUFFICIENT_BALANCE', 422, 'The wallet does not hold enough of the token.'],
  InsufficientAllowance: ['INSUFFICIENT_ALLOWANCE', 422, 'The token approval is too low.'],
  TransferFromFailed: ['TRANSFER_FAILED', 422, 'The token transfer failed: check the balance and the approval.'],
  TransferFailed: ['TRANSFER_FAILED', 422, 'The token transfer failed.'],
};

/** Errors thrown by the tokens and libraries the hook calls, for decoding revert data. */
export const revertAbi = parseAbi([
  'error InsufficientBalance()',
  'error InsufficientAllowance()',
  'error TransferFromFailed()',
  'error TransferFailed()',
]);

/** A sentence for a revert by its Solidity error name, or null for an unknown one. */
export function describeRevert(errorName: string): string | null {
  return REVERTS[errorName]?.[2] ?? null;
}

/** Maps contract reverts and transport failures onto API error codes. */
export function toViseError(error: unknown): ViseError {
  if (error instanceof ViseError) return error;
  if (error instanceof BaseError) {
    const revert = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const known = REVERTS[revert.data?.errorName ?? ''];
      if (known) return new ViseError(...known);
      return new ViseError('CONTRACT_REVERT', 400, revert.shortMessage);
    }
    return new ViseError('RPC_DEGRADED', 503, `The RPC endpoint did not answer: ${error.shortMessage}`);
  }
  return new ViseError('INTERNAL', 500, error instanceof Error ? error.message : String(error));
}

const KNOWN_CHAINS: Record<number, Chain> = {
  [mainnet.id]: mainnet,
  [sepolia.id]: sepolia,
  [foundry.id]: foundry,
  [baseSepolia.id]: baseSepolia,
  [unichainSepolia.id]: unichainSepolia,
};

export function chainFor(chainId: number): Chain {
  return (
    KNOWN_CHAINS[chainId] ??
    defineChain({
      id: chainId,
      name: `Chain ${chainId}`,
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: { default: { http: [] } },
    })
  );
}

/** Reads go through viem's multicall batching wherever the chain has Multicall3. */
export function createViseClient(config: Pick<ViseConfig, 'chainId' | 'rpcUrls'>): PublicClient {
  return createPublicClient({
    chain: chainFor(config.chainId),
    transport: fallback(config.rpcUrls.map((url) => http(url, { timeout: 12_000 }))),
    batch: { multicall: true },
    // anvil mines every second; receipts need not wait the default four.
    pollingInterval: config.chainId === foundry.id ? 1_000 : 4_000,
  });
}

/** ENS lives on mainnet and Sepolia. Anywhere else it needs its own RPC (ENS_RPC_URL). */
function createEnsClient(config: ViseConfig, client: PublicClient): PublicClient | null {
  if (config.ensRpcUrl) {
    return createPublicClient({ chain: chainFor(config.ensChainId), transport: http(config.ensRpcUrl) });
  }
  return config.chainId === mainnet.id || config.chainId === sepolia.id ? client : null;
}

export const POOL_RECORD_KEYS = ['vise.hookAddress', 'vise.poolId', 'vise.quoteCurrency', 'agent.mcp'] as const;
export const AGENT_RECORD_KEYS = [
  'agent.registry',
  'agent.role',
  'agent.maxPremiumUsd',
  'accounts.owned',
  'payment.preference',
] as const;

export type Deployment = { hook: Address; poolId: Hex; source: 'ens' | 'env' };

export type Ctx = {
  config: ViseConfig;
  client: PublicClient;
  ensClient: PublicClient | null;
  deployment: Deployment;
  /** The pool name's text records, when a name is configured */
  poolEns: EnsRecords | null;
};

/** Reads text records live. A name that does not resolve yields nulls and an `error`, never a throw. */
export async function readEnsRecords(
  ctx: Pick<Ctx, 'config' | 'ensClient'>,
  name: string,
  keys: readonly string[],
): Promise<EnsRecords> {
  const empty = Object.fromEntries(keys.map((key) => [key, null]));
  if (!ctx.ensClient) {
    return {
      name,
      chainId: ctx.config.ensChainId,
      records: empty,
      error: `ENS is not deployed on chain ${ctx.config.chainId}. Set ENS_RPC_URL to resolve names from Sepolia or mainnet.`,
    };
  }
  const client = ctx.ensClient;
  const chainId = client.chain?.id ?? ctx.config.ensChainId;
  let normalized: string;
  try {
    normalized = normalize(name);
  } catch {
    return { name, chainId, records: empty, error: `"${name}" is not a valid ENS name.` };
  }
  let error: string | null = null;
  const values = await Promise.all(
    keys.map((key) =>
      client
        .getEnsText({
          name: normalized,
          key,
          ...(ctx.config.ensUniversalResolver ? { universalResolverAddress: ctx.config.ensUniversalResolver } : {}),
        })
        .catch((cause: unknown) => {
          error ??= cause instanceof BaseError ? cause.shortMessage : String(cause);
          return null;
        }),
    ),
  );
  return { name, chainId, records: Object.fromEntries(keys.map((key, i) => [key, values[i] || null])), error };
}

/**
 * Finds the hook and pool. The ENS name's `vise.hookAddress` and `vise.poolId` records win;
 * VISE_HOOK_ADDRESS and VISE_POOL_ID are the fallback when the name has no records yet.
 */
export async function createContext(config: ViseConfig): Promise<Ctx> {
  const client = createViseClient(config);
  const base = { config, client, ensClient: createEnsClient(config, client) };

  let poolEns: EnsRecords | null = null;
  if (config.ensPoolName) {
    poolEns = await readEnsRecords(base, config.ensPoolName, POOL_RECORD_KEYS);
    const hook = poolEns.records['vise.hookAddress'];
    const poolId = poolEns.records['vise.poolId'];
    if (hook && isAddress(hook) && poolId && isHex(poolId) && size(poolId) === 32) {
      return { ...base, poolEns, deployment: { hook, poolId, source: 'ens' } };
    }
  }
  if (config.hookAddress && config.poolId) {
    return { ...base, poolEns, deployment: { hook: config.hookAddress, poolId: config.poolId, source: 'env' } };
  }
  throw new ViseError(
    'NOT_CONFIGURED',
    503,
    `${config.ensPoolName} has no vise.hookAddress and vise.poolId text records${poolEns?.error ? ` (${poolEns.error})` : ''}, and VISE_HOOK_ADDRESS and VISE_POOL_ID are not set.`,
  );
}

/** ENSIP-28 `accounts.owned`: CAIP-10 account ids, separated by commas or whitespace. */
export function parseOwnedAccounts(value: string | null): { chainId: number; address: Address }[] {
  const accounts: { chainId: number; address: Address }[] = [];
  for (const part of (value ?? '').split(/[\s,]+/)) {
    const match = /^eip155:(\d+):(0x[0-9a-fA-F]{40})$/.exec(part);
    if (match && isAddress(match[2]!)) accounts.push({ chainId: Number(match[1]), address: match[2] as Address });
  }
  return accounts;
}

/** ENSIP-31 `payment.preference`: a CAIP-19 asset id such as `eip155:11155111/erc20:0x…`. */
export function parsePaymentPreference(value: string | null): { chainId: number; token: Address } | null {
  const match = /^eip155:(\d+)\/erc20:(0x[0-9a-fA-F]{40})$/.exec((value ?? '').trim());
  return match && isAddress(match[2]!) ? { chainId: Number(match[1]), token: match[2] as Address } : null;
}
