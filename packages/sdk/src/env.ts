// Side-effect import for Node entry points: loads the repository's root `.env`, if there is one.
// Variables already set in the process environment win.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
