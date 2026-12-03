import { existsSync } from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

// One .env at the repository root configures every app. Values already in the environment win.
const rootEnv = path.resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config: NextConfig = {
  // The workspace packages ship TypeScript source.
  transpilePackages: ['@vise-protocol/sdk', '@vise-protocol/mcp-server'],
};

export default config;
