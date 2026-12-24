/**
 * VeriACR Independent Adversarial & Invariant QA Suite
 * Actively tries to BREAK scoring, structural validation, importers, exporters, and version diffs.
 * Run: node test/adversarial.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WCAG_CRITERIA } from '../site/core/catalog.mjs';
import { lintACR, diffACRs } from '../site/core/engine.mjs';
import { parseDocxVpat, parseOpenAcrYaml, parsePdfVpat } from '../site/core/importers.mjs';
import { exportDocxBytes, exportAccessibleHtml } from '../site/core/exporters.mjs';

const WCAG_IDS = new Set(WCAG_CRITERIA.map((c) => c.id));

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSampleJson = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'samples', name), 'utf8'));
const REF_DATE = '2026-12-21';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ [ADV] ${name}`);
}

function assertInvariants(res, label) {
  if (res.counts.critical > 0) {
    assert.ok(res.score <= 59, `[${label}] Critical finding allowed score ${res.score} > 59`);
    assert.equal(res.verdict, 'LIKELY REJECTED', `[${label}] Critical finding verdict was ${res.verdict}`);
  } else if (res.counts.high > 0) {
    assert.ok(res.score <= 84, `[${label}] High finding allowed score ${res.score} > 84`);
    assert.equal(res.verdict, 'AT RISK — NEEDS REVISION', `[${label}] High finding verdict was ${res.verdict}`);
  }
  if (res.score === 100) {
    assert.equal(res.findings.length, 0, `[${label}] Score 100 with non-empty findings`);
    assert.equal(res.stats.missingCount, 0, `[${label}] Score 100 with missing required criteria`);
    assert.equal(res.stats.duplicateIds.length, 0, `[${label}] Score 100 with duplicate criteria`);
    assert.equal(res.verdict, 'PROCUREMENT READY', `[${label}] Score 100 verdict mismatch`);
  }
}

console.log('\nRunning VeriACR Adversarial & Invariant QA Suite...\n');

await test('A01: Empty entries[] with perfect metadata MUST fail (score <= 15, LIKELY REJECTED)', () => {
  const clean = readSampleJson('courseflow-v34-acr.json');
  const empty = { meta: structuredClone(clean.meta), entries: [] };
  const res = lintACR(empty, null, REF_DATE);
  assertInvariants(res, 'A01');
  assert.ok(res.score <= 15, `Expected <= 15, got ${res.score}`);
  assert.equal(res.verdict, 'LIKELY REJECTED');
  assert.ok(res.findings.some((f) => f.ruleId === 'RF-STRUCT-EMPTY'));
});

await test('A02: Null, empty object, non-array entries, and malformed rows NEVER crash or score high', () => {
  const cleanMeta = readSampleJson('courseflow-v34-acr.json').meta;
  const cases = [
    null,
    {},
    { meta: cleanMeta, entries: 'not-an-array' },
    { meta: cleanMeta, entries: [null, undefined, {}, { criterionId: '' }, { criterionId: '9.9.9', conformance: 'Supports', remarks: 'fake' }] },
  ];
  for (let i = 0; i < cases.length; i++) {
    const res = lintACR(cases[i], null, REF_DATE);
    assertInvariants(res, `A02-${i}`);
    assert.ok(res.score <= 15, `Case ${i} scored ${res.score}`);
    assert.equal(res.verdict, 'LIKELY REJECTED');
  }
});

await test('A03: Deleting just 1 required criterion (WCAG or 508 or EN 301 549) blocks 100 & fails RF-STRUCT-MISSING', () => {
  for (const dropId of ['1.1.1', '2.5.8', '302.1', '12.1.1']) {
    const mutated = readSampleJson('courseflow-v34-acr.json');
    mutated.entries = mutated.entries.filter((e) => e.criterionId !== dropId);
    const res = lintACR(mutated, null, REF_DATE);
    assertInvariants(res, `A03-${dropId}`);
    assert.equal(res.stats.missingCount, 1);
    assert.ok(res.stats.missingIds.includes(dropId));
    assert.ok(res.findings.some((f) => f.ruleId === 'RF-STRUCT-MISSING'));
    assert.equal(res.verdict, 'LIKELY REJECTED');
  }
});

await test('A04: Partial table with only 5 clean entries fails RF-STRUCT-MISSING', () => {
  const partial = readSampleJson('courseflow-v34-acr.json');
  partial.meta.edition = 'WCAG';
  partial.entries = partial.entries.slice(0, 5);
  const res = lintACR(partial, null, REF_DATE);
  assertInvariants(res, 'A04');
  assert.equal(res.stats.missingCount, 51);
  assert.equal(res.verdict, 'LIKELY REJECTED');
});

await test('A05: Identical duplicate row triggers high RF-STRUCT-DUP and blocks 100/PROCUREMENT READY', () => {
  const dup = readSampleJson('courseflow-v34-acr.json');
  dup.entries.push(structuredClone(dup.entries[0]));
  const res = lintACR(dup, null, REF_DATE);
  assertInvariants(res, 'A05');
  assert.ok(res.stats.duplicateIds.includes(dup.entries[0].criterionId));
  assert.ok(res.findings.some((f) => f.ruleId === 'RF-STRUCT-DUP' && f.severity === 'high'));
  assert.ok(res.score <= 84);
  assert.notEqual(res.verdict, 'PROCUREMENT READY');
});

await test('A06: Conflicting duplicate row (Supports vs Partially Supports) triggers critical RF-STRUCT-DUP', () => {
  const dup = readSampleJson('courseflow-v34-acr.json');
  dup.entries.push({
    criterionId: '1.4.3',
    conformance: 'Supports',
    remarks: 'Contradictory duplicate row claiming full support.',
  });
  const res = lintACR(dup, null, REF_DATE);
  assertInvariants(res, 'A06');
  assert.ok(res.stats.conflictingDuplicateIds.includes('1.4.3'));
  assert.ok(res.findings.some((f) => f.ruleId === 'RF-STRUCT-DUP' && f.severity === 'critical' && f.criterionId === '1.4.3'));
  assert.equal(res.verdict, 'LIKELY REJECTED');
});

await test('A07: Real DOCX & OpenACR YAML structural defects (empty, partial, conflicting duplicate) are preserved & caught', async () => {
  // Partial GSA OpenACR YAML (only 12 rows -> must NOT pass as 100!)
  const gsaYaml = fs.readFileSync(path.join(ROOT, 'site', 'samples', 'gsa-openacr-sample.yaml'), 'utf8');
  const parsedYaml = parseOpenAcrYaml(gsaYaml, 'gsa-openacr-sample.yaml');
  assert.equal(parsedYaml.entries.length, 12);
  const yamlLint = lintACR(parsedYaml, null, REF_DATE);
  assertInvariants(yamlLint, 'A07-yaml');
  assert.ok(yamlLint.stats.missingCount > 50);
  assert.equal(yamlLint.verdict, 'LIKELY REJECTED');

  // Duplicate row in OpenACR YAML
  const dupYaml = gsaYaml + `\n      - num: 1.1.1\n        components:\n          - name: web\n            adherence:\n              level: does-not-support\n              notes: Conflicting second 1.1.1 row.\n`;
  const parsedDupYaml = parseOpenAcrYaml(dupYaml, 'dup.yaml');
  const dupYamlLint = lintACR(parsedDupYaml, null, REF_DATE);
  assertInvariants(dupYamlLint, 'A07-dupyaml');
  assert.ok(dupYamlLint.findings.some((f) => f.ruleId === 'RF-STRUCT-DUP' && f.severity === 'critical' && f.criterionId === '1.1.1'));

  // Round-trip clean INT DOCX must NOT trigger false duplicates from Roadmap table!
  const clean = readSampleJson('courseflow-v34-acr.json');
  const cleanDocx = exportDocxBytes(clean, 'INT', { tier: 'pro' });
  const reparsed = await parseDocxVpat(cleanDocx, 'clean-int.docx');
  assert.equal(reparsed.importedFrom.duplicates.length, 0, 'Roadmap table caused false duplicate rows!');
  assert.equal(reparsed.importedFrom.parsedCriteriaCount, 75);
});

await test('A08: Edition mismatch (56-row WCAG ACR linted as INT) triggers RF-STRUCT-MISSING for 19 missing 508/EU rows', () => {
  const wcagOnly = readSampleJson('courseflow-v34-acr.json');
  wcagOnly.meta.edition = 'WCAG';
  wcagOnly.entries = wcagOnly.entries.filter((e) => WCAG_IDS.has(e.criterionId));
  const asWcag = lintACR(wcagOnly, null, REF_DATE, { edition: 'WCAG' });
  assert.equal(asWcag.score, 100);
  assert.equal(asWcag.stats.wcagTotal, 56);

  const asInt = lintACR(wcagOnly, null, REF_DATE, { edition: 'INT' });
  assertInvariants(asInt, 'A08-int');
  assert.equal(asInt.stats.missingCount, 19);
  assert.equal(asInt.verdict, 'LIKELY REJECTED');
});

await test('A09: Gaming RF-01 with excessive Not Applicable (>40%) triggers RF-04', () => {
  const gamed = readSampleJson('courseflow-v34-acr.json');
  gamed.meta.edition = 'WCAG';
  gamed.entries = gamed.entries.filter((e) => WCAG_IDS.has(e.criterionId));
  let naMade = 0;
  for (const e of gamed.entries) {
    if (naMade < 26 && !['1.1.1', '1.3.1', '1.4.3', '2.1.1', '2.4.2', '2.4.7', '3.1.1', '3.3.2', '4.1.2', '4.1.1'].includes(e.criterionId)) {
      e.conformance = 'Not Applicable';
      e.remarks = 'Detailed justification explaining this media or sensor feature does not exist.';
      naMade++;
    }
  }
  const res = lintACR(gamed, null, REF_DATE, { edition: 'WCAG' });
  assertInvariants(res, 'A09');
  assert.ok(res.findings.some((f) => f.ruleId === 'RF-04'));
  assert.ok(res.score <= 84);
});

await test('A10: Blank remarks on >50% of Supports rows triggers high RF-02', () => {
  const blankSupports = readSampleJson('courseflow-v34-acr.json');
  for (const e of blankSupports.entries) {
    if (e.conformance === 'Supports' && e.criterionId !== '4.1.1') e.remarks = '';
  }
  const res = lintACR(blankSupports, null, REF_DATE);
  assertInvariants(res, 'A10');
  assert.ok(res.findings.some((f) => f.ruleId === 'RF-02'));
  assert.ok(res.score <= 84);
});

await test('A11: Blank productName, future reportDate, and bogus edition are caught', () => {
  const badMeta = readSampleJson('courseflow-v34-acr.json');
  badMeta.meta.productName = '';
  badMeta.meta.reportDate = '2099-05-01';
  badMeta.meta.edition = 'BOGUS';
  const res = lintACR(badMeta, null, REF_DATE);
  assertInvariants(res, 'A11');
  assert.ok(res.findings.some((f) => f.title.includes('Missing Product Name')));
  assert.ok(res.findings.some((f) => f.title.includes('Future Report Date')));
  assert.ok(res.findings.some((f) => f.title.includes('Unrecognized VPAT')));
});

await test('A12: diffACRs captures Removed, Added, Remediation Date Slip, Duplicates, and satisfies Set-Partition Invariant', () => {
  const v1 = readSampleJson('courseflow-v33-acr.json');
  const v2 = readSampleJson('courseflow-v34-acr.json');

  // Remove 3 criteria from v2, add 1 brand-new custom/edition entry only in v2, slip remediation date on 4.1.2
  v1.entries = v1.entries.filter((e) => e.criterionId !== '12.2.4'); // so 12.2.4 is ADDED in v2
  v2.entries = v2.entries.filter((e) => !['1.4.3', '2.5.8', '302.1'].includes(e.criterionId)); // REMOVED in v2
  const r412 = v2.entries.find((e) => e.criterionId === '4.1.2');
  r412.remediation.targetDate = '2027-09-30';

  const d = diffACRs(v1, v2);
  assert.equal(d.summary.removed, 3);
  assert.deepEqual(d.removed.map((i) => i.criterionId).sort(), ['1.4.3', '2.5.8', '302.1']);
  assert.equal(d.summary.added, 1);
  assert.equal(d.added[0].criterionId, '12.2.4');
  assert.ok(d.remarksUpdated.some((i) => i.criterionId === '4.1.2'), 'Remediation targetDate slip was missed');

  const unionSize = new Set([...v1.entries.map((e) => e.criterionId), ...v2.entries.map((e) => e.criterionId)]).size;
  const accounted =
    d.summary.removed +
    d.summary.added +
    d.summary.improved +
    d.summary.regressed +
    d.summary.remarksUpdated +
    d.summary.unchanged;
  assert.equal(accounted, unionSize, `Diff partition leak: accounted=${accounted}, union=${unionSize}`);
});

await test('A13: XSS & XML-breaking payloads are safely escaped in HTML and DOCX exports', () => {
  const xss = readSampleJson('courseflow-v34-acr.json');
  xss.meta.productName = '<script>alert("xss")</script> & Co.';
  xss.entries[0].remarks = 'Tested <img src=x onerror=alert(1)> & "quotes" \'apostrophes\'.';
  const html = exportAccessibleHtml(xss, 'WCAG', { agencyName: '<script>evil()</script>' });
  assert.ok(!html.includes('<script>'), 'Raw <script> leaked into HTML export!');
  assert.ok(html.includes('&lt;script&gt;'));

  const docx = exportDocxBytes(xss, 'WCAG', { tier: 'pro', agencyName: 'A & B <Consulting>' });
  const str = Buffer.from(docx).toString('utf8');
  assert.ok(!str.includes('<script>alert'), 'Unescaped XML tag in DOCX!');
});

await test('A14: Corrupt or truncated DOCX throws clean error (never hangs or passes silently)', async () => {
  await assert.rejects(() => parseDocxVpat(new Uint8Array([1, 2, 3, 4]), 'tiny.docx'), /too small|Invalid/i);
  await assert.rejects(() => parseDocxVpat(new Uint8Array(100), 'zeros.docx'), /End of Central Directory/i);
});

await test('A15: 50 Deterministic Seeded Mutations all obey strict Score & Verdict Mathematical Invariants', () => {
  const base = readSampleJson('courseflow-v34-acr.json');
  let seed = 20261221;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  for (let i = 0; i < 50; i++) {
    const m = structuredClone(base);
    const mode = i % 5;
    if (mode === 0) {
      // Randomly drop 1..15 rows
      const drops = 1 + Math.floor(rand() * 15);
      for (let d = 0; d < drops; d++) m.entries.splice(Math.floor(rand() * m.entries.length), 1);
    } else if (mode === 1) {
      // Duplicate random row (sometimes conflicting)
      const pick = structuredClone(m.entries[Math.floor(rand() * m.entries.length)]);
      if (i % 2 === 0) pick.conformance = pick.conformance === 'Supports' ? 'Does Not Support' : 'Supports';
      m.entries.push(pick);
    } else if (mode === 2) {
      // Corrupt conformance term or clear remarks
      const pick = m.entries[Math.floor(rand() * m.entries.length)];
      pick.conformance = i % 2 === 0 ? 'Kinda Works' : 'Partially Supports';
      pick.remarks = '';
    } else if (mode === 3) {
      // Wipe entries completely or corrupt metadata
      if (i % 2 === 0) m.entries = [];
      else m.meta.reportDate = '2022-01-01';
    } else {
      // Switch edition mismatch
      m.entries = m.entries.filter((e) => WCAG_IDS.has(e.criterionId));
      m.meta.edition = 'INT';
    }

    const res = lintACR(m, null, REF_DATE);
    assertInvariants(res, `A15-mut-${i}-mode-${mode}`);
    assert.ok(res.score < 100, `Mutation ${i} (mode ${mode}) unexpectedly scored 100!`);
  }
});

// ============================================================
// A16: Real-World PDF.js Edge Cases (Corrupt PDF, Image-Only PDF, Centered Headers & Multi-Line AT Methods)
// ============================================================
await test('A16: parsePdfVpat handles corrupt/image-only PDFs cleanly and parses centered-header multi-line AT PDFs without false positives', async () => {
  const corruptPdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Length 8 /Filter /FlateDecode >>\nstream\nXXXX\nendstream\nendobj\n');
  await assert.rejects(() => parsePdfVpat(corruptPdf, 'corrupt.pdf'), /Could not open PDF via PDF\.js/i);

  // Build valid minimal spec-compliant PDF with 0 table rows (simulating scanned image-only PDF)
  const buildPdf = (ops) => {
    const data = Buffer.from(ops, 'latin1');
    const objs = [
      Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'),
      Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'latin1'),
      Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 600] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n', 'latin1'),
      Buffer.from('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n', 'latin1'),
      Buffer.concat([Buffer.from(`5 0 obj\n<< /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n', 'latin1')]),
    ];
    const parts = [Buffer.from('%PDF-1.4\n', 'latin1')];
    let pos = parts[0].length;
    const offsets = [0];
    for (const o of objs) { offsets.push(pos); parts.push(o); pos += o.length; }
    let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objs.length; i++) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    parts.push(Buffer.from(xref + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
    return Buffer.concat(parts);
  };

  const scannedPdf = buildPdf('BT /F1 10 Tf 40 500 Td (Scanned Cover Page Only) Tj ET');
  await assert.rejects(() => parsePdfVpat(scannedPdf, 'scanned.pdf'), /Could not extract structured VPAT criteria rows/i);

  // Multi-line Evaluation Methods with AT on line 2 + centered headers + UTC Month-Year date + Desktop IDE 2.4.2 N/A
  const realLayoutOps = [
    'BT', '/F1 10 Tf',
    '1 0 0 1 36 560 Tm (Name of Product/Version: Studio Desktop IDE 2026.1) Tj',
    '1 0 0 1 36 544 Tm (Report Date: November 2025) Tj',
    '1 0 0 1 36 528 Tm (Evaluation Methods Used: Combination of automated axe-core and manual testing against applicable) Tj',
    '1 0 0 1 36 512 Tm (WCAG 2.1 criteria using NVDA 2025 with Chrome and VoiceOver on macOS.) Tj',
    '1 0 0 1 36 492 Tm (Web Content Accessibility Guidelines 2.1 Level A \\(Yes\\) Level AA \\(Yes\\)) Tj',
    '1 0 0 1 36 478 Tm (Web Content Accessibility Guidelines 2.2 Level A \\(No\\) Level AA \\(No\\)) Tj',
    '1 0 0 1 120 450 Tm (Criteria) Tj',
    '1 0 0 1 340 450 Tm (Conformance Level) Tj',
    '1 0 0 1 540 450 Tm (Remarks and Explanations) Tj',
    '1 0 0 1 36 420 Tm (1.1.1 Non-text Content) Tj',
    '1 0 0 1 350 420 Tm (Supports) Tj',
    '1 0 0 1 480 420 Tm (All icons provide descriptive accessible names.) Tj',
    '1 0 0 1 36 400 Tm (2.4.2 Page Titled) Tj',
    '1 0 0 1 350 400 Tm (Not Applicable) Tj',
    '1 0 0 1 480 400 Tm (Non-web desktop IDE software under Section 508 E207.2.) Tj',
    '1 0 0 1 36 380 Tm (4.1.2 Name, Role, Value) Tj',
    '1 0 0 1 350 380 Tm (Supports) Tj',
    '1 0 0 1 480 380 Tm (All custom toolbar controls expose ARIA roles.) Tj',
    'ET',
  ].join('\n');
  const parsed = await parsePdfVpat(buildPdf(realLayoutOps), 'desktop-ide.pdf');
  assert.equal(parsed.meta.reportDate, '2025-11-01');
  assert.equal(parsed.meta.wcagVersion, '2.1');
  assert.ok(/NVDA.*VoiceOver/i.test(parsed.meta.evaluationMethods.join(' ')));
  assert.equal(parsed.entries.length, 3);
  assert.ok(parsed.entries[0].remarks.includes('descriptive accessible names'));
  const lint = lintACR(parsed, null, '2026-12-24');
  assert.ok(!lint.findings.some((f) => f.ruleId === 'RF-05'), 'Multi-line NVDA/VoiceOver Evaluation Methods false-triggered RF-05!');
  assert.ok(!lint.findings.some((f) => f.ruleId === 'RF-04'), 'Non-web desktop IDE 2.4.2 N/A false-triggered RF-04!');
});

await test('A17: parseDocxVpat skips summary-only Level table when full Remarks table exists', async () => {
  const summaryTable =
    '<w:tbl>' +
    '<w:tr><w:tc><w:p><w:t>WCAG Criterion</w:t></w:p></w:tc><w:tc><w:p><w:t>Level</w:t></w:p></w:tc><w:tc><w:p><w:t>Evaluation</w:t></w:p></w:tc></w:tr>' +
    '<w:tr><w:tc><w:p><w:t>1.1.1 Non-text Content</w:t></w:p></w:tc><w:tc><w:p><w:t>A</w:t></w:p></w:tc><w:tc><w:p><w:t>Partially Supports</w:t></w:p></w:tc></w:tr>' +
    '</w:tbl>';
  const fullTable =
    '<w:tbl>' +
    '<w:tr><w:tc><w:p><w:t>Criteria</w:t></w:p></w:tc><w:tc><w:p><w:t>Conformance Level</w:t></w:p></w:tc><w:tc><w:p><w:t>Remarks and Explanations</w:t></w:p></w:tc></w:tr>' +
    '<w:tr><w:tc><w:p><w:t>1.1.1 Non-text Content</w:t></w:p></w:tc><w:tc><w:p><w:t>Partially Supports</w:t></w:p></w:tc><w:tc><w:p><w:t>Charts missing alt; Target Fix: 2027-Q1.</w:t></w:p></w:tc></w:tr>' +
    '</w:tbl>';
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${summaryTable}${fullTable}</w:body></w:document>`;
  const data = new TextEncoder().encode(xml);
  const name = new TextEncoder().encode('word/document.xml');
  // minimal STORE zip builder
  const lh = new Uint8Array(30 + name.length);
  const lv = new DataView(lh.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint32(18, data.length, true);
  lv.setUint32(22, data.length, true);
  lv.setUint16(26, name.length, true);
  lh.set(name, 30);
  const cd = new Uint8Array(46 + name.length);
  const cv = new DataView(cd.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint32(20, data.length, true);
  cv.setUint32(24, data.length, true);
  cv.setUint16(28, name.length, true);
  cd.set(name, 46);
  const cdOffset = lh.length + data.length;
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, cd.length, true);
  ev.setUint32(16, cdOffset, true);
  const zip = new Uint8Array(cdOffset + cd.length + 22);
  zip.set(lh, 0);
  zip.set(data, lh.length);
  zip.set(cd, cdOffset);
  zip.set(eocd, cdOffset + cd.length);

  const parsed = await parseDocxVpat(zip, 'clinical-style.docx');
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].conformance, 'Partially Supports');
});

console.log(`\nAll ${passed} Adversarial & Invariant QA tests passed.\n`);
