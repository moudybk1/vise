import '@vise-protocol/sdk/env';
import { ViseError, chainFor, createContext, loadConfig, toViseError, type Ctx } from '@vise-protocol/sdk';
import { createWalletClient, http, isHex, size, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

// Shared by the three entry points: configuration, a signer, logging, and a polling loop.

export const log = (message: string) => console.log(`${new Date().toISOString().slice(11, 19)}  ${message}`);

/** Loads the root .env and resolves the hook and pool, or exits naming what is missing. */
export async function connect(): Promise<Ctx> {
  const setup = loadConfig(process.env);
  if (!setup.ok) {
    for (const name of setup.missing) console.error(`${name} is not set.`);
    for (const problem of setup.invalid) console.error(`${problem}.`);
    console.error('Set them in .env at the repository root (see .env.example).');
    process.exit(1);
  }
  return createContext(setup.config);
}

/** A signer from the first of `names` that holds a 32-byte hex private key. */
export function signer(ctx: Ctx, ...names: string[]) {
  for (const name of names) {
    const key = process.env[name]?.trim();
    if (!key) continue;
    if (!isHex(key) || size(key) !== 32) {
      console.error(`${name} is not a 32-byte hex private key.`);
      process.exit(1);
    }
    const account = privateKeyToAccount(key);
    const wallet = createWalletClient({ account, chain: chainFor(ctx.config.chainId), transport: http(ctx.config.rpcUrls[0]) });
    return { key: key as Hex, account, wallet };
  }
  console.error(`${names.join(' or ')} is not set. Use a funded testnet key, never one that holds real funds.`);
  process.exit(1);
}

/** Runs `work` now and then every `seconds`, logging failures instead of dying on them. */
export async function every(seconds: number, once: boolean, work: () => Promise<void>): Promise<void> {
  for (;;) {
    try {
      await work();
    } catch (error) {
      const { code, message } = toViseError(error);
      log(`${code}: ${message}`);
      if (once) process.exit(1);
    }
    if (once) return;
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}

/** The address of a 32-byte hex private key, or null when the value is not one. */
export function addressOfKeyOrNull(value: string | undefined) {
  const key = value?.trim();
  return key && isHex(key) && size(key) === 32 ? privateKeyToAccount(key).address : null;
}

export { ViseError };
