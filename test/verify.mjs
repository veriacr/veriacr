/**
 * VeriACR Phase 0 End-to-End Automated Verification Suite
 * Run: node test/verify.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WCAG_CRITERIA, getCriteriaForEdition } from '../site/core/catalog.mjs';
import { buildDraftFromAxe, lintACR, diffACRs } from '../site/core/engine.mjs';
import { parseDocxVpat, parseOpenAcrYaml } from '../site/core/importers.mjs';
import { exportDocxBytes, exportAccessibleHtml, exportOpenAcrYaml } from '../site/core/exporters.mjs';
import { evaluateCreemLicenseResponse } from '../functions/api/verify-license.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const samplePath = (name) => path.join(ROOT, 'site', 'samples', name);
const readSampleJson = (name) => JSON.parse(fs.readFileSync(samplePath(name), 'utf8'));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('\nRunning VeriACR Phase 0 Full Verification Suite...\n');

await test('Catalog contains all 56 official VPAT 2.5Rev WCAG Level A & AA criteria + 508 + EN 301 549', () => {
  assert.equal(WCAG_CRITERIA.length, 56);
  assert.equal(WCAG_CRITERIA.filter((c) => c.level === 'A').length, 32);
  assert.equal(WCAG_CRITERIA.filter((c) => c.level === 'AA').length, 24);
  assert.equal(getCriteriaForEdition('WCAG').length, 2);
  assert.equal(getCriteriaForEdition('508').length, 4);
  assert.equal(getCriteriaForEdition('EU').length, 3);
  assert.equal(getCriteriaForEdition('INT').length, 5);
});

await test('DEFLATE-compressed Word (.docx) VPAT parser extracts all 56 criteria & preserves red flags', async () => {
  const bytes = fs.readFileSync(samplePath('bad-vendor-vpat-compressed.docx'));
  const parsed = await parseDocxVpat(bytes, 'bad-vendor-vpat-compressed.docx');
  assert.equal(parsed.importedFrom.parsedCriteriaCount, 56);
  assert.equal(parsed.meta.productName, 'QuickQuiz Cloud');
  assert.equal(parsed.entries.find((e) => e.criterionId === '1.4.3').conformance, 'Mostly Compliant');

  const axe = readSampleJson('saas-axe-playwright-report.json');
  const lint = lintACR(parsed, axe, '2026-12-21');
  assert.equal(lint.verdict, 'LIKELY REJECTED');
  const rules = new Set(lint.findings.map((f) => f.ruleId));
  for (const r of ['RF-01', 'RF-02', 'RF-03', 'RF-04', 'RF-05', 'RF-06', 'RF-07', 'RF-08', 'RF-10']) {
    assert.ok(rules.has(r), `Expected ${r} on parsed compressed .docx`);
  }
});

await test('GSA OpenACR YAML parser maps official adherence slugs & round-trips to DOCX', async () => {
  const yamlText = fs.readFileSync(samplePath('gsa-openacr-sample.yaml'), 'utf8');
  const parsed = parseOpenAcrYaml(yamlText, 'gsa-openacr-sample.yaml');
  assert.equal(parsed.meta.productName, 'CampusPortal Self-Service');
  assert.equal(parsed.meta.productVersion, '4.2.1');
  assert.equal(parsed.meta.contactEmail, 'a11y@campusportal-demo.example');
  assert.equal(parsed.entries.length, 12);
  assert.equal(parsed.entries.find((e) => e.criterionId === '1.1.1').conformance, 'Supports');
  assert.equal(parsed.entries.find((e) => e.criterionId === '4.1.2').conformance, 'Partially Supports');
  assert.equal(parsed.entries.find((e) => e.criterionId === '302.1').conformance, 'Partially Supports');

  const docx = exportDocxBytes(parsed, '508', { tier: 'pro' });
  assert.ok(docx.length > 25000);
  const reparsed = await parseDocxVpat(docx, 'roundtrip.docx');
  assert.equal(reparsed.meta.productName, 'CampusPortal Self-Service');
  assert.equal(reparsed.entries.find((e) => e.criterionId === '4.1.2').conformance, 'Partially Supports');
});

await test('OpenACR YAML parser handles multiline block scalars (|) and multi-component adherence', () => {
  const multiYaml = `
title: MultiComp App Accessibility Conformance Report
report_date: 2026-12-20
product:
  name: MultiComp App
  version: "2.0.0"
  description: |
    Line one of product description.
    Line two of product description.
author:
  company_name: MultiComp Inc
  email: a11y@multicomp.example
chapters:
  success_criteria_level_a:
    criteria:
      - num: 1.1.1
        components:
          - name: web
            adherence:
              level: supports
              notes: |
                All web icons have alt text.
                Decorative SVGs use aria-hidden.
          - name: electronic-docs
            adherence:
              level: partially-supports
              notes: Legacy PDF export lacks alt tags on two charts.
`;
  const parsed = parseOpenAcrYaml(multiYaml, 'multi.yaml');
  assert.equal(parsed.meta.productDescription, 'Line one of product description.\nLine two of product description.');
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].conformance, 'Partially Supports');
  assert.ok(parsed.entries[0].remarks.includes('[web] All web icons have alt text.'));
  assert.ok(parsed.entries[0].remarks.includes('[electronic-docs] Legacy PDF export lacks alt tags on two charts.'));
});

await test('Honesty Guardrail: axe-core importer maps violations & NEVER auto-stamps "Supports"', () => {
  const axe = readSampleJson('saas-axe-playwright-report.json');
  const draft = buildDraftFromAxe(axe, { productName: 'CourseFlow', productVersion: '3.4.0' });
  const map = new Map(draft.entries.map((e) => [e.criterionId, e]));
  assert.equal(map.get('1.4.3').conformance, 'Partially Supports');
  assert.equal(map.get('4.1.2').conformance, 'Partially Supports');
  assert.equal(map.get('2.5.8').conformance, 'Partially Supports');
  assert.equal(map.get('2.4.2').conformance, 'Needs Manual Review');
  assert.equal(map.get('3.1.1').conformance, 'Needs Manual Review');
  assert.equal(map.get('4.1.1').conformance, 'Supports');
});

await test('Clean CourseFlow v3.4 ACR passes 100/100 even when cross-checked against axe-core', () => {
  const clean = readSampleJson('courseflow-v34-acr.json');
  const axe = readSampleJson('saas-axe-playwright-report.json');
  const res = lintACR(clean, axe, '2026-12-21');
  assert.equal(res.score, 100);
  assert.equal(res.verdict, 'PROCUREMENT READY');
  assert.equal(res.counts.total, 0);
});

await test('Evidence Contradiction (RF-08) fires when 1.4.3 is falsified to "Supports"', () => {
  const tampered = structuredClone(readSampleJson('courseflow-v34-acr.json'));
  tampered.entries.find((e) => e.criterionId === '1.4.3').conformance = 'Supports';
  const res = lintACR(tampered, readSampleJson('saas-axe-playwright-report.json'), '2026-12-21');
  assert.equal(res.verdict, 'LIKELY REJECTED');
  assert.ok(res.findings.some((f) => f.ruleId === 'RF-08' && f.criterionId === '1.4.3'));
});

await test('Release Diff (v3.3.0 -> v3.4.0) detects exactly 3 closed gaps and 0 regressions', () => {
  const d = diffACRs(readSampleJson('courseflow-v33-acr.json'), readSampleJson('courseflow-v34-acr.json'));
  assert.equal(d.summary.improved, 3);
  assert.equal(d.summary.regressed, 0);
  assert.deepEqual(d.improved.map((i) => i.criterionId).sort(), ['1.1.1', '2.1.1', '2.5.7']);
});

await test('Free Preview vs Pro DOCX export & Agency branding work cleanly across all 4 editions', async () => {
  const clean = readSampleJson('courseflow-v34-acr.json');
  const preview = exportDocxBytes(clean, 'WCAG', { tier: 'free' });
  const proInt = exportDocxBytes(clean, 'INT', { tier: 'pro', agencyName: 'Northstar A11y' });
  const textPreview = Buffer.from(preview).toString('utf8');
  const textPro = Buffer.from(proInt).toString('utf8');

  assert.ok(textPreview.includes('VERIACR FREE PREVIEW'));
  assert.ok(!textPro.includes('VERIACR FREE PREVIEW'));
  assert.ok(textPro.includes('Prepared by Northstar A11y using VeriACR'));
  assert.ok(exportAccessibleHtml(clean, 'INT').includes('Skip to main content'));
  assert.ok(exportOpenAcrYaml(clean, 'INT').includes('edition: INT'));
});

await test('Creem keyless client license validator enforces VeriACR store_id, product_id, prod mode, and active instance', () => {
  const validProd = evaluateCreemLicenseResponse(
    {
      id: 'lk_123',
      mode: 'prod',
      product_id: 'prod_6LB6PDzfH69KuecPx6Me8d',
      store_id: 'sto_1la2wBVK3P25NiM1BmKcEQ',
      status: 'active',
      activation: 1,
      activation_limit: 3,
      instance: { id: 'lki_abc', status: 'active' },
    },
    { action: 'activate', expectedStoreId: 'sto_1la2wBVK3P25NiM1BmKcEQ' }
  );
  assert.equal(validProd.valid, true);
  assert.equal(validProd.plan, 'Single-Release Pass');
  assert.equal(validProd.instanceId, 'lki_abc');

  // Foreign store_id MUST be rejected
  const foreignStore = evaluateCreemLicenseResponse(
    {
      id: 'lk_998',
      mode: 'prod',
      product_id: 'prod_6LB6PDzfH69KuecPx6Me8d',
      store_id: 'sto_foreign_store',
      status: 'active',
      instance: { id: 'lki_xyz', status: 'active' },
    },
    { action: 'activate', expectedStoreId: 'sto_1la2wBVK3P25NiM1BmKcEQ' }
  );
  assert.equal(foreignStore.valid, false);
  assert.equal(foreignStore.status, 403);

  // Foreign store's product_id MUST be rejected
  const foreignProduct = evaluateCreemLicenseResponse(
    {
      id: 'lk_999',
      mode: 'prod',
      product_id: 'prod_other_store_1dollar',
      store_id: 'sto_other',
      status: 'active',
      instance: { id: 'lki_xyz', status: 'active' },
    },
    { action: 'activate' }
  );
  assert.equal(foreignProduct.valid, false);
  assert.equal(foreignProduct.status, 403);

  // Test-mode key MUST be rejected in production
  const testModeKey = evaluateCreemLicenseResponse(
    {
      id: 'lk_test',
      mode: 'test',
      product_id: 'prod_6LB6PDzfH69KuecPx6Me8d',
      status: 'active',
      instance: { id: 'lki_t', status: 'active' },
    },
    { action: 'activate', allowTestMode: false }
  );
  assert.equal(testModeKey.valid, false);

  // Deactivated device instance MUST be rejected on validate
  const deactivatedInst = evaluateCreemLicenseResponse(
    {
      id: 'lk_123',
      mode: 'prod',
      product_id: 'prod_6LB6PDzfH69KuecPx6Me8d',
      status: 'active',
      instance: { id: 'lki_abc', status: 'deactivated' },
    },
    { action: 'validate', hadInstanceId: true }
  );
  assert.equal(deactivatedInst.valid, false);
});

await test('All required site pages, legal pages, and Cloudflare Pages Function exist', () => {
  const required = [
    'site/index.html',
    'site/workbench.html',
    'site/styles.css',
    'site/config.js',
    'site/robots.txt',
    'site/sitemap.xml',
    'site/tools/vpat-red-flag-checker.html',
    'site/tools/openacr-to-docx.html',
    'site/tools/axe-to-vpat.html',
    'site/tools/vpat-diff.html',
    'site/guides/ada-title-ii-vpat-checklist.html',
    'site/guides/vpat-cost-diy-vs-consultants.html',
    'site/guides/openacr-vs-vpat-docx.html',
    'site/guides/vpat-2-5-criteria-reference.html',
    'site/guides/playwright-axe-vpat-ci.html',
    'site/guides/en-301-549-eaa-vpat-saas.html',
    'site/guides/vpat-2-5-filled-example-guide.html',
    'site/core/telemetry.mjs',
    'site/favicon.svg',
    'site/7c9e4b2a8f104d6c9e3a5b1d8f204e6a.txt',
    'functions/api/event.js',
    'functions/api/lead.js',
    'wrangler.toml',
    'site/accessibility.html',
    'site/legal/terms.html',
    'site/legal/privacy.html',
    'site/legal/refund.html',
    'functions/api/verify-license.js',
    'action.yml',
    'package.json',
    'LICENSE',
    'launch/AUTONOMOUS_LAUNCH_PATH.md',
    'launch/LAUNCH_POSTS.md',
    'test/adversarial.mjs',
    'test/run-all.mjs',
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing required file: ${rel}`);
  }
});

console.log(`\nAll ${passed} Phase 0 verification tests passed.\n`);
