/**
 * Unified Verification Runner — runs BOTH functional acceptance tests AND adversarial/invariant QA suite.
 * Run: node test/run-all.mjs
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const suites = ['verify.mjs', 'adversarial.mjs'];

for (const s of suites) {
  const full = path.join(DIR, s);
  const res = spawnSync(process.execPath, [full], { stdio: 'inherit' });
  if (res.status !== 0) {
    console.error(`\n✗ QA Suite failed: ${s} (exit code ${res.status})`);
    process.exit(res.status || 1);
  }
}

console.log('✓ ALL FUNCTIONAL + ADVERSARIAL QA SUITES PASSED.\n');
