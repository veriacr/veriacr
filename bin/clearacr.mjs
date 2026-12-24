#!/usr/bin/env node
/**
 * VeriACR CLI — Zero-dependency developer & CI tool for VPAT® 2.5Rev / OpenACR workflows.
 * Accepts Word (.docx), GSA OpenACR (.yaml/.yml), VeriACR (.json), and Playwright axe-core (.json).
 *
 * Commands:
 *   veriacr lint <file.docx|file.yaml|file.json> [--axe <axe.json>] [--date YYYY-MM-DD] [--ci]
 *   veriacr import-axe <axe.json> --out <draft.json> [--name "App"] [--version "1.0"]
 *   veriacr export <file.docx|file.yaml|file.json> [--edition WCAG|508|EU|INT] [--format docx|html|yaml|all] [--out-dir ./out]
 *   veriacr diff <old-file> <new-file>
 */

import fs from 'node:fs';
import path from 'node:path';
import { buildDraftFromAxe, lintACR, diffACRs } from '../site/core/engine.mjs';
import { parseDocxVpat, parseOpenAcrYaml, parsePdfVpat } from '../site/core/importers.mjs';
import { exportDocxBytes, exportAccessibleHtml, exportOpenAcrYaml } from '../site/core/exporters.mjs';

const VERIFY_ENDPOINT = 'https://veriacr.com/api/verify-license';

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

async function readAcrAny(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.docx')) {
    return await parseDocxVpat(fs.readFileSync(filePath), path.basename(filePath));
  }
  if (lower.endsWith('.pdf')) {
    return await parsePdfVpat(fs.readFileSync(filePath), path.basename(filePath));
  }
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) {
    return parseOpenAcrYaml(fs.readFileSync(filePath, 'utf8'), path.basename(filePath));
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

async function verifyProLicense(rawKey) {
  const key = String(rawKey || '').trim();
  if (!key) return { active: false, message: '' };
  try {
    const resp = await fetch(VERIFY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, action: 'validate' }),
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data.valid) {
      return { active: true, plan: data.plan || 'Pro', message: data.message || 'Verified' };
    }
    return { active: false, message: data.message || `License rejected (HTTP ${resp.status}).` };
  } catch (err) {
    return { active: false, message: `License verification request failed: ${err.message}` };
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function slugify(str) {
  return String(str || 'acr')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'acr';
}

function printUsage() {
  console.log(`VeriACR CLI (Evidence-First VPAT® 2.5Rev / OpenACR Workbench)

Usage:
  veriacr lint <vpat.docx|vpat.pdf|openacr.yaml|acr.json> [--axe <axe.json>] [--date YYYY-MM-DD] [--ci]
  veriacr import-axe <axe.json> --out <draft.json> [--name "Product"] [--version "1.0"]
  veriacr export <vpat.docx|openacr.yaml|acr.json> [--edition WCAG|508|EU|INT] [--format yaml|docx|html|all] [--license <key>] [--out-dir ./out]
  veriacr diff <old-acr> <new-acr>
`);
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional[0];

  if (!cmd || flags.help) {
    printUsage();
    process.exit(0);
  }

  if (cmd === 'lint') {
    const acrPath = positional[1];
    if (!acrPath) {
      console.error('Error: missing input file (.docx, .yaml, or .json).');
      process.exit(2);
    }
    const acr = await readAcrAny(acrPath);
    const axe = flags.axe ? readJson(flags.axe) : null;
    const lintOpts = flags.edition ? { edition: flags.edition } : {};
    const result = lintACR(acr, axe, flags.date || null, lintOpts);

    console.log(`\n=== VeriACR Procurement Red-Flag Linter ===`);
    console.log(`Input   : ${acrPath}${acr.importedFrom ? ` (${acr.importedFrom.format}, ${acr.importedFrom.parsedCriteriaCount} unique / ${acr.importedFrom.rawRowCount} raw rows)` : ''}`);
    if (acr.importedFrom?.heuristicNotice) {
      console.log(`Notice  : ${acr.importedFrom.heuristicNotice}`);
    }
    console.log(`Product : ${acr.meta?.productName || '(unnamed)'} ${acr.meta?.productVersion || '(no version)'} [Edition: ${result.edition}]`);
    console.log(`Coverage: ${result.stats.presentRequired}/${result.stats.requiredTotal} required criteria (${result.stats.missingCount} missing, ${result.stats.duplicateIds.length} duplicate)`);
    console.log(`Score   : ${result.score}/100`);
    console.log(`Verdict : ${result.verdict}`);
    console.log(`Summary : ${result.counts.critical} critical | ${result.counts.high} high | ${result.counts.medium} medium\n`);

    if (result.findings.length === 0) {
      console.log('✓ Zero procurement red flags detected. Ready for buyer submission.\n');
    } else {
      for (const f of result.findings) {
        console.log(`[${f.severity.toUpperCase()} ${f.ruleId}] ${f.title}`);
        console.log(`  Detail : ${f.detail}`);
        if (f.fix) console.log(`  Fix    : ${f.fix}`);
      }
      console.log('');
    }
    if (flags.ci && result.counts.critical > 0) {
      process.exit(1);
    }
  } else if (cmd === 'import-axe') {
    const axePath = positional[1];
    if (!axePath) {
      console.error('Error: missing <axe.json> path.');
      process.exit(2);
    }
    const axe = readJson(axePath);
    const draft = buildDraftFromAxe(axe, {
      productName: flags.name || axe.product || 'Web Application',
      productVersion: flags.version || axe.version || '1.0.0',
      vendorName: flags.vendor || '',
      contactEmail: flags.email || '',
    });
    const outPath = flags.out || 'acr-draft.json';
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(draft, null, 2), 'utf8');

    const violations = draft.entries.filter((e) => e.verificationState === 'auto_violation').length;
    const pendingManual = draft.entries.filter((e) => e.conformance === 'Needs Manual Review').length;
    console.log(`\n✓ Imported axe-core evidence from ${axePath}`);
    console.log(`  Routes scanned          : ${draft.evidenceSummary.scannedUrls.length}`);
    console.log(`  Criteria w/ defects     : ${violations} (auto-flagged Partially/Does Not Support)`);
    console.log(`  Pending manual review   : ${pendingManual} (honesty guardrail refused to auto-stamp "Supports")`);
    console.log(`  Saved working draft to  : ${outPath}\n`);
  } else if (cmd === 'export') {
    const acrPath = positional[1];
    if (!acrPath) {
      console.error('Error: missing input file (.docx, .pdf, .yaml, or .json).');
      process.exit(2);
    }
    const acr = await readAcrAny(acrPath);
    const requestedEdition = (flags.edition || acr.meta?.edition || 'INT').toUpperCase();
    const format = (flags.format || 'yaml').toLowerCase();
    const outDir = path.resolve(flags['out-dir'] || './out');
    fs.mkdirSync(outDir, { recursive: true });

    const licKey = flags.license || flags['license-key'] || process.env.VERIACR_LICENSE_KEY || '';
    let lic = { active: false, message: '' };
    if (licKey) {
      lic = await verifyProLicense(licKey);
      if (!lic.active) {
        console.error(`License verification failed: ${lic.message}`);
        process.exit(2);
      }
    }

    const activeEdition = lic.active ? requestedEdition : 'WCAG';
    const baseName = `${slugify(acr.meta?.productName)}-${slugify(acr.meta?.productVersion)}-vpat25-${activeEdition.toLowerCase()}`;
    const written = [];

    if (format === 'all' || format === 'docx') {
      const suffix = lic.active ? '' : '-preview';
      const p = path.join(outDir, `${baseName}${suffix}.docx`);
      fs.writeFileSync(p, exportDocxBytes(acr, activeEdition, { tier: lic.active ? 'pro' : 'free', agencyName: flags.agency || '' }));
      written.push(p);
      if (!lic.active && requestedEdition !== 'WCAG') {
        console.log(`Note: Clean unbranded ${requestedEdition} Edition .docx requires a VeriACR license key (--license <key>). Exported free WCAG preview .docx instead.`);
      }
    }
    if (format === 'all' || format === 'html') {
      if (lic.active) {
        const p = path.join(outDir, `${baseName}.html`);
        fs.writeFileSync(p, exportAccessibleHtml(acr, activeEdition, { agencyName: flags.agency || '' }), 'utf8');
        written.push(p);
      } else if (format === 'html') {
        console.error('Clean standalone HTML export requires a VeriACR license key (--license <key> or https://veriacr.com/#pricing). OpenACR YAML and WCAG preview .docx remain free.');
        process.exit(2);
      } else {
        console.log('Note: Skipped standalone Pro .html export (pass --license <key> from https://veriacr.com/#pricing to unlock).');
      }
    }
    if (format === 'all' || format === 'yaml') {
      const p = path.join(outDir, `${baseName}.openacr.yaml`);
      fs.writeFileSync(p, exportOpenAcrYaml(acr, requestedEdition), 'utf8');
      written.push(p);
    }

    console.log(`\n✓ Exported ${activeEdition} Edition from ${acrPath}:`);
    for (const w of written) {
      const sz = fs.statSync(w).size;
      console.log(`  - ${w} (${sz.toLocaleString()} bytes)`);
    }
    console.log('');
  } else if (cmd === 'diff') {
    const [oldPath, newPath] = [positional[1], positional[2]];
    if (!oldPath || !newPath) {
      console.error('Error: usage: veriacr diff <old-acr> <new-acr>');
      process.exit(2);
    }
    const d = diffACRs(await readAcrAny(oldPath), await readAcrAny(newPath));
    console.log(`\n=== VeriACR Version Diff (${d.fromVersion} -> ${d.toVersion}) ===`);
    console.log(
      `Improved: ${d.summary.improved} | Regressed: ${d.summary.regressed} | Removed: ${d.summary.removed} | Added: ${d.summary.added} | Remarks Updated: ${d.summary.remarksUpdated}\n`
    );
    if (d.duplicates.old.length || d.duplicates.new.length) {
      console.log(`! Duplicates detected — Old: [${d.duplicates.old.join(', ')}] | New: [${d.duplicates.new.join(', ')}]`);
    }
    if (d.removed.length) {
      console.log('Removed Criteria (deleted from new release):');
      for (const item of d.removed) console.log(`  ! REMOVED ${item.label} (was: ${item.from})`);
    }
    if (d.added.length) {
      console.log('Added Criteria:');
      for (const item of d.added) console.log(`  * ADDED   ${item.label} (now: ${item.to})`);
    }
    if (d.improved.length) {
      console.log('Improved Criteria:');
      for (const item of d.improved) console.log(`  + ${item.label}: ${item.from} -> ${item.to}`);
    }
    if (d.regressed.length) {
      console.log('Regressed Criteria:');
      for (const item of d.regressed) console.log(`  - ${item.label}: ${item.from} -> ${item.to}`);
    }
    console.log('');
  } else {
    console.error(`Unknown command: ${cmd}`);
    printUsage();
    process.exit(2);
  }
}

main().catch((err) => {
  console.error('Fatal error:', err.message);
  process.exit(1);
});
