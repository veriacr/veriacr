/**
 * VeriACR Independent Adversarial & Invariant QA Suite
 * Actively tries to BREAK scoring, structural validation, importers, exporters, and version diffs.
 * Run: node test/adversarial.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WCAG_CRITERIA, getCriteriaForEdition } from '../site/core/catalog.mjs';
import {
  lintACR,
  diffACRs,
  SECTION_508_E207_2_NON_WEB_EXEMPT,
  EN_301_549_CH11_NON_WEB_NA,
  isExplicitNonWebSoftwareScope,
  isNonWebExemptForEdition,
} from '../site/core/engine.mjs';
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
  // W3C WCAG 2.2 has 55 active Level A/AA criteria (excluding removed 4.1.1); 55 - 5 = 50 missing.
  assert.equal(res.stats.missingCount, 50);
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

  // Multi-line Evaluation Methods with AT on line 2 + centered headers + UTC Month-Year date + spaced PDF criterion IDs (1 .3.1 / 1 .3.2)
  const realLayoutOps = [
    'BT', '/F1 10 Tf',
    '1 0 0 1 36 560 Tm (Name of Product/Version: Studio Desktop Client 2026.1) Tj',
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
    '1 0 0 1 36 400 Tm (1.3.1 Info and Relationships) Tj',
    '1 0 0 1 350 400 Tm (Partially Supports) Tj',
    '1 0 0 1 480 400 Tm (Partial support in visual stylesheet editor; Target: 2027-Q1, Workaround: XML text view.) Tj',
    '1 0 0 1 36 380 Tm (1.3.2 Meaningful Sequence) Tj',
    '1 0 0 1 350 380 Tm (Supports) Tj',
    '1 0 0 1 480 380 Tm (Reading order verified with NVDA and VoiceOver.) Tj',
    'ET',
  ].join('\n');
  const parsed = await parsePdfVpat(buildPdf(realLayoutOps), 'desktop-client.pdf');
  assert.equal(parsed.meta.reportDate, '2025-11-01');
  assert.equal(parsed.meta.wcagVersion, '2.1');
  assert.ok(/NVDA.*VoiceOver/i.test(parsed.meta.evaluationMethods.join(' ')));
  assert.equal(parsed.entries.length, 3);
  assert.equal(parsed.entries[1].criterionId, '1.3.1');
  assert.equal(parsed.entries[1].conformance, 'Partially Supports');
  assert.equal(parsed.entries[2].criterionId, '1.3.2');
  assert.equal(parsed.entries[2].conformance, 'Supports');
  assert.ok(parsed.entries[0].remarks.includes('descriptive accessible names'));
  const lint = lintACR(parsed, null, '2026-12-24');
  assert.ok(!lint.findings.some((f) => f.ruleId === 'RF-05'), 'Multi-line NVDA/VoiceOver Evaluation Methods false-triggered RF-05!');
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

await test('A18: Section 508 E207.2 Exception 2 & EN 301 549 Clause 11 non-web exemptions (positive & negative scope checks)', () => {
  // Exact statutory set for Revised Section 508 E207.2 Exception 2
  assert.deepEqual([...SECTION_508_E207_2_NON_WEB_EXEMPT].sort(), ['2.4.1', '2.4.5', '3.2.3', '3.2.4']);
  assert.ok(!SECTION_508_E207_2_NON_WEB_EXEMPT.has('2.4.2'), '2.4.2 is NOT exempted by Section 508 E207.2!');
  assert.ok(!SECTION_508_E207_2_NON_WEB_EXEMPT.has('3.1.1'), '3.1.1 is NOT exempted by Section 508 E207.2!');
  assert.deepEqual([...EN_301_549_CH11_NON_WEB_NA].sort(), ['2.4.1', '2.4.2', '2.4.5', '3.1.2', '3.2.3', '3.2.4']);
  assert.ok(!EN_301_549_CH11_NON_WEB_NA.has('3.1.1'), '3.1.1 still applies to non-web software under EN 301 549 / WCAG2ICT!');

  // Negative scope tests: web editors, cloud IDEs, bare "editor"/"IDE"/"desktop", hybrid apps, negated desktop, and PDF documents must NOT be treated as non-web software
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Cloud Web Editor IDE', productDescription: 'Browser-based collaborative code editor.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Acme Markdown Editor', productDescription: 'Rich text editor for documents.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Desktop Client & Web App', productDescription: 'Hybrid SaaS web application and desktop client.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Suite', productDescription: 'Web and desktop client.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Suite', productDescription: 'Web + desktop client.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productType: 'hybrid', productName: 'Desktop Client' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productType: 'non-web-software', productName: 'Desktop Client', notes: 'Desktop client excluded.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productType: 'non-web-software', productName: 'Annual Report', productDescription: 'PDF-only document.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Suite', productDescription: 'Browser version and desktop client.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Portal', productDescription: 'HTML pages served over HTTPS. No desktop client.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Portal', productDescription: 'Online HTML pages.' }, 'The desktop client is excluded from this report.'), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Annual Report', productDescription: 'A PDF document, not a web application.' }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Zoom Desktop Client', scopeUrls: ['https://app.example.com'] }), false);
  assert.equal(isExplicitNonWebSoftwareScope({ productType: 'non-web-software', productName: 'Web Editor & Desktop Client', scopeUrls: ['https://editor.example.com'] }), false);

  // Positive scope tests: affirmative standalone non-web software (desktop or native mobile) without web-app surfaces
  const nonWebMeta = { productName: 'Zoom Desktop Client v6.0.0 for Windows', productDescription: 'Native Windows desktop application.' };
  assert.equal(isExplicitNonWebSoftwareScope(nonWebMeta, 'The product is not a web application.'), true);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'StyleVision 2023', notes: 'Only the sections for SOFTWARE Conformance' }), true);
  assert.equal(isExplicitNonWebSoftwareScope({ productName: 'Field App', productDescription: 'Standalone native Android app with no web content.' }), true);

  // Scope separation across 508 / EU / INT / WCAG
  assert.equal(isNonWebExemptForEdition('2.4.5', '508', nonWebMeta), true);
  assert.equal(isNonWebExemptForEdition('2.4.2', '508', nonWebMeta), false);
  assert.equal(isNonWebExemptForEdition('3.1.1', '508', nonWebMeta), false);
  assert.equal(isNonWebExemptForEdition('2.4.2', 'EU', nonWebMeta), true);
  assert.equal(isNonWebExemptForEdition('3.1.1', 'EU', nonWebMeta), false);
  assert.equal(isNonWebExemptForEdition('2.4.2', 'INT', nonWebMeta), false);
  assert.equal(isNonWebExemptForEdition('2.4.2', 'WCAG', nonWebMeta), false);

  // End-to-end lintACR checks
  const makeAcr = (edition, metaOverride, criterionId, remarks) => {
    const sample = readSampleJson('courseflow-v34-acr.json');
    sample.meta = { ...sample.meta, ...metaOverride, edition, scopeUrls: metaOverride.scopeUrls || [] };
    const row = sample.entries.find((e) => e.criterionId === criterionId);
    row.conformance = 'Not Applicable';
    row.remarks = remarks;
    return sample;
  };

  // 1) Section 508 non-web software marking 2.4.2 or 3.1.1 N/A -> MUST flag RF-04 (NOT exempted by E207.2)
  const r508_242 = lintACR(makeAcr('508', nonWebMeta, '2.4.2', 'Non-web desktop software.'), null, REF_DATE);
  assert.ok(r508_242.findings.some((f) => f.ruleId === 'RF-04' && f.criterionId === '2.4.2'), '508 non-web 2.4.2 N/A must NOT be silently exempted by E207.2');

  const r508_311 = lintACR(makeAcr('508', nonWebMeta, '3.1.1', 'The product is not a web application.'), null, REF_DATE);
  assert.ok(r508_311.findings.some((f) => f.ruleId === 'RF-04' && f.criterionId === '3.1.1'), '508 non-web 3.1.1 N/A must NOT be silently exempted by E207.2');

  // 2) EN 301 549 (EU) explicit non-web software marking 2.4.2 N/A -> NO RF-04, while 3.1.1 N/A -> MUST flag RF-04
  const rEu_242 = lintACR(makeAcr('EU', nonWebMeta, '2.4.2', 'Non-web software excluded under EN 301 549 Clause 11.'), null, REF_DATE);
  assert.ok(!rEu_242.findings.some((f) => f.ruleId === 'RF-04' && f.criterionId === '2.4.2'), 'EU non-web 2.4.2 N/A should not trigger RF-04');

  const rEu_311 = lintACR(makeAcr('EU', nonWebMeta, '3.1.1', 'The product is not a web application.'), null, REF_DATE);
  assert.ok(rEu_311.findings.some((f) => f.ruleId === 'RF-04' && f.criterionId === '3.1.1'), 'EU non-web 3.1.1 N/A must still trigger RF-04');

  // 3) Web editor / online IDE on EU edition marking 2.4.2 N/A -> MUST flag RF-04 (never falsely exempted!)
  const webEditorMeta = { productName: 'Online Code Editor IDE', productDescription: 'Web-based collaborative code editor.' };
  const rWebEd = lintACR(makeAcr('EU', webEditorMeta, '2.4.2', 'Editor canvas handles layout dynamically.'), null, REF_DATE);
  assert.ok(rWebEd.findings.some((f) => f.ruleId === 'RF-04' && f.criterionId === '2.4.2'), 'Web editor 2.4.2 N/A must NOT be misclassified as non-web software!');
});

await test('A19: WCAG 2.0 (38) / 2.1 (50) / 2.2 (55 active) / unknown, 4.1.1 obsolete, ITI cross-refs, Not Evaluated on 508, and generic manual AT', () => {
  // 1) Active criteria counts per WCAG version
  assert.equal(getCriteriaForEdition('WCAG', { wcagVersion: '2.0' }).flatMap((g) => g.criteria).length, 38);
  assert.equal(getCriteriaForEdition('WCAG', { wcagVersion: '2.1' }).flatMap((g) => g.criteria).length, 50);
  assert.equal(getCriteriaForEdition('WCAG', { wcagVersion: '2.2', excludeObsolete: true }).flatMap((g) => g.criteria).length, 55);

  // 2) W3C WCAG 2.2 ACR omitting removed 4.1.1 MUST score 100/100 without false RF-STRUCT-MISSING
  const v22No411 = readSampleJson('courseflow-v34-acr.json');
  v22No411.meta.edition = 'WCAG';
  v22No411.meta.wcagVersion = '2.2';
  v22No411.entries = v22No411.entries.filter((e) => WCAG_IDS.has(e.criterionId) && e.criterionId !== '4.1.1');
  const res22 = lintACR(v22No411, null, REF_DATE);
  assert.equal(res22.score, 100);
  assert.equal(res22.stats.missingCount, 0);

  // 3) WCAG 2.0 ACR (38 rows) MUST NOT demand 2.1/2.2 rows
  const v20 = readSampleJson('courseflow-v34-acr.json');
  const v20Ids = new Set(getCriteriaForEdition('WCAG', { wcagVersion: '2.0' }).flatMap((g) => g.criteria.map((c) => c.id)));
  v20.meta.edition = 'WCAG';
  v20.meta.wcagVersion = '2.0';
  v20.entries = v20.entries.filter((e) => v20Ids.has(e.criterionId));
  const res20 = lintACR(v20, null, REF_DATE);
  assert.equal(res20.wcagVersion, '2.0');
  assert.equal(res20.stats.missingCount, 0);
  assert.equal(res20.score, 100);

  // 4) Unknown WCAG version fires RF-STRUCT high advisory without fabricating missing 2.1/2.2 criteria
  const vUnk = structuredClone(v20);
  vUnk.meta.wcagVersion = 'unknown';
  vUnk.meta.notes = 'Vendor report.';
  vUnk.meta.evaluationMethods = ['Manual keyboard-only and NVDA screen reader audit.'];
  const resUnk = lintACR(vUnk, null, REF_DATE);
  assert.equal(resUnk.wcagVersion, 'unknown');
  assert.equal(resUnk.stats.missingCount, 0);
  assert.ok(resUnk.findings.some((f) => f.ruleId === 'RF-STRUCT' && f.title.includes('Undetermined WCAG Version')));

  // 5) Official ITI cross-references on 602.3 / 12.1.2 / 12.2.4 allowed; Not Evaluated on 508 302.1 rejected
  const intSample = readSampleJson('courseflow-v34-acr.json');
  for (const cid of ['602.3', '12.1.2', '12.2.4']) {
    const row = intSample.entries.find((e) => e.criterionId === cid);
    row.conformance = 'See WCAG 2.1 section';
    row.remarks = 'See information in WCAG section';
  }
  const intOk = lintACR(intSample, null, REF_DATE);
  assert.ok(!intOk.findings.some((f) => f.ruleId === 'RF-03'), 'Official ITI cross-ref wrongly flagged RF-03!');

  const bad508 = structuredClone(intSample);
  bad508.entries.find((e) => e.criterionId === '302.1').conformance = 'Not Evaluated';
  const bad508Res = lintACR(bad508, null, REF_DATE);
  assert.ok(bad508Res.findings.some((f) => f.ruleId === 'RF-03' && f.criterionId === '302.1'), 'Not Evaluated on 508 302.1 must trigger critical RF-03!');

  // 6) Generic manual testing phrase without named AT -> medium Advisory (never Critical Automated-Only); official AAA/EN Ch.9 not unknown
  const genericAt = readSampleJson('courseflow-v34-acr.json');
  genericAt.meta.evaluationMethods = ['Evaluated via automated scans and manual testing with assistive technologies.'];
  genericAt.meta.assistiveTechMatrix = [];
  genericAt.entries.push({ criterionId: '9.1.1.1', conformance: 'Supports', remarks: 'Mapped EN clause.' });
  const genericRes = lintACR(genericAt, null, REF_DATE);
  assert.ok(genericRes.findings.some((f) => f.ruleId === 'RF-05' && f.severity === 'medium'));
  assert.ok(!genericRes.findings.some((f) => f.ruleId === 'RF-05' && f.severity === 'critical'));
  assert.ok(!genericRes.findings.some((f) => f.ruleId === 'RF-STRUCT-UNKNOWN'));
});

const buildSinglePagePdf = async (ops, extraStream = '') => {
  const zlib = await import('node:zlib');
  const streamData = zlib.default.deflateSync(Buffer.from(ops + extraStream, 'latin1'));
  const objs = [
    Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'),
    Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'latin1'),
    Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 792 612] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n', 'latin1'),
    Buffer.from('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n', 'latin1'),
    Buffer.concat([Buffer.from(`5 0 obj\n<< /Length ${streamData.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), streamData, Buffer.from('\nendstream\nendobj\n', 'latin1')]),
  ];
  const header = Buffer.from('%PDF-1.4\n', 'latin1');
  const parts = [header]; const offsets = [0]; let pos = header.length;
  for (const o of objs) { offsets.push(pos); parts.push(o); pos += o.length; }
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  parts.push(Buffer.from(xref + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
};

await test('A20: PDF & DOCX parsers handle Supports with exceptions, multi-scope collapse, BrM supports prose, vector grid, repeated headers, & Altova 1.3.1 (REG-ALTOVA-01)', async () => {

  // Vector bordered 3-column table with vertically-centered remark starting slightly above col0,
  // "Supports with exceptions", multi-scope Web/Software/Closed: N/A, and "BrM supports" in Remarks
  const rects = [
    '36 470 720 30 re S',
    '36 400 720 70 re S',
    '36 330 720 70 re S',
    '36 260 720 70 re S',
    '367 260 1 240 re S',
    '512 260 1 240 re S',
  ].join('\n');
  const ops = [
    rects,
    '\nBT /F1 10 Tf',
    '1 0 0 1 36 560 Tm (Name of Product/Version: VectorApp v4.2) Tj',
    '1 0 0 1 40 480 Tm (Criteria) Tj',
    '1 0 0 1 374 480 Tm (Conformance Level) Tj',
    '1 0 0 1 520 480 Tm (Remarks and Explanations) Tj',
    // Row 1 (y 400..470): Supports with exceptions + vertically-centered remark above col0 Y
    '1 0 0 1 520 458 Tm (Minor alt-text exception on hero chart.) Tj',
    '1 0 0 1 40 440 Tm (1.1.1 Non-text Content) Tj',
    '1 0 0 1 374 440 Tm (Supports with exceptions) Tj',
    // Row 2 (y 330..400): Multi-scope Web/Software Partially Supported + Closed N/A + "BrM supports" prose in Remarks
    '1 0 0 1 40 385 Tm (1.3.1 Info and Relationships) Tj',
    '1 0 0 1 374 385 Tm (Web: Partially Supported) Tj',
    '1 0 0 1 374 370 Tm (Software: Partially Supported) Tj',
    '1 0 0 1 374 355 Tm (Closed: Not Applicable) Tj',
    '1 0 0 1 520 385 Tm (BrM supports tables in main views.) Tj',
    // Row 3 (y 260..330): Spaced Altova-style criterion ID 1 .3.2
    '1 0 0 1 40 300 Tm (1 .3.2 Meaningful Sequence) Tj',
    '1 0 0 1 374 300 Tm (Supports) Tj',
    '1 0 0 1 520 300 Tm (Reading sequence verified.) Tj',
    // Page footer number outside table (must NOT corrupt row 3!)
    '1 0 0 1 400 20 Tm (27) Tj',
    'ET',
  ].join('\n');

  const parsed = await parsePdfVpat(await buildSinglePagePdf(ops), 'vector-qa.pdf');
  assert.equal(parsed.entries.length, 3);
  assert.equal(parsed.entries.every((e) => e.manualVerified === false), true, 'PDF rows must NEVER auto-stamp manualVerified: true!');
  assert.equal(parsed.entries[0].conformance, 'Partially Supports', 'Supports with exceptions must map to Partially Supports!');
  assert.ok(parsed.entries[0].remarks.includes('Minor alt-text exception'), 'Vertically centered remark lost or migrated!');
  assert.equal(parsed.entries[1].conformance, 'Partially Supports', 'Closed: Not Applicable must not swallow Web/Software Partially Supported!');
  assert.equal(parsed.entries[1].scopeRatings.length, 3);
  assert.ok(parsed.entries[1].remarks.includes('BrM supports'), 'Remarks prose corrupted or leaked!');
  assert.equal(parsed.entries[2].criterionId, '1.3.2');
  assert.equal(parsed.entries[2].conformance, 'Supports');

  // REG-ALTOVA-01: real altova_vpat.pdf regression if present in TEMP
  const altovaPath = path.join(process.env.TEMP || 'C:/Users/TC/AppData/Local/Temp', 'vpat-audit', 'altova_vpat.pdf');
  if (fs.existsSync(altovaPath)) {
    const altova = await parsePdfVpat(fs.readFileSync(altovaPath), 'altova_vpat.pdf');
    assert.equal(altova.entries.find((e) => e.criterionId === '1.3.1')?.conformance, 'Partially Supports');
    assert.equal(altova.entries.find((e) => e.criterionId === '1.3.2')?.conformance, 'Supports');
  }
});

await test('A21: Split 2-band PDF headers, centered-Remarks multi-scope vector grid, YAML blank scope, EU scoped NA & unknown version', async () => {
  // Split 2-band header (Shadow Health pattern) + centered Remarks header with scoped text inside Col 2
  const rects = [
    '36 442 720 20 re S',
    '36 422 720 20 re S',
    '36 360 720 62 re S',
    '36 280 720 80 re S',
    '36 200 720 80 re S',
    '36 130 720 70 re S',
    '371 130 1 332 re S',
    '505 130 1 332 re S',
  ].join('\n');

  const ops = [
    rects,
    '\nBT /F1 10 Tf',
    '1 0 0 1 36 550 Tm (Name of Product/Version: LandscapeApp v2.0) Tj',
    // Header split across two horizontal lines (WCAG 2.1 + Checkpoint)
    '1 0 0 1 42 448 Tm (WCAG 2.1) Tj',
    '1 0 0 1 383 448 Tm (Conformance) Tj',
    '1 0 0 1 560 448 Tm (Remarks and Explanations) Tj',
    '1 0 0 1 42 428 Tm (Checkpoint) Tj',
    '1 0 0 1 383 428 Tm (Level) Tj',
    // Row 1: Col 2 starts at 508 (< centered Remarks 560!) with Web: Not Applicable
    '1 0 0 1 42 400 Tm (1.1.1 Non-text Content) Tj',
    '1 0 0 1 375 400 Tm (Web: Supports) Tj',
    '1 0 0 1 508 400 Tm (Web: Not Applicable elsewhere; alt text on main UI.) Tj',
    // Row 2: Electronic Docs: followed immediately by Software:
    '1 0 0 1 42 320 Tm (1.3.1 Info and Relationships) Tj',
    '1 0 0 1 375 320 Tm (Web: Partially Supports Electronic Docs: Software:) Tj',
    '1 0 0 1 508 320 Tm (Web: Table headers missing on mobile settings.) Tj',
    // Row 3: 12.1.2 conditional parenthetical
    '1 0 0 1 42 240 Tm (12.1.2 Accessible product documentation) Tj',
    '1 0 0 1 375 240 Tm (See WCAG 2.x section \\(If not authoring tool, enter Not Applicable\\)) Tj',
    '1 0 0 1 508 240 Tm (See WCAG 2.x section.) Tj',
    // Row 4: Incomplete multi-scope with Not Evaluated + blank
    '1 0 0 1 42 165 Tm (1.4.1 Use of Color) Tj',
    '1 0 0 1 375 165 Tm (Web: Not Evaluated) Tj',
    '1 0 0 1 375 152 Tm (Software:) Tj',
    '1 0 0 1 508 165 Tm (Pending software review.) Tj',
    'ET',
  ].join('\n');

  const pdfAcr = await parsePdfVpat(await buildSinglePagePdf(ops), 'landscape-split.pdf');
  assert.equal(pdfAcr.entries.length, 4);
  assert.equal(pdfAcr.entries[0].conformance, 'Supports');
  assert.ok(pdfAcr.entries[0].remarks.includes('Web: Not Applicable'), 'Col 2 text starting before centered header leaked into Col 1!');
  assert.equal(pdfAcr.entries[1].conformance, 'Partially Supports');
  assert.equal(pdfAcr.entries[1].scopeRatings.length, 3);
  assert.equal(pdfAcr.entries[2].criterionId, '12.1.2');
  assert.equal(pdfAcr.entries[2].conformance, 'See WCAG 2.x section');
  assert.equal(pdfAcr.entries[3].conformance, 'Needs Manual Review');
  const neLint = lintACR(pdfAcr);
  assert.equal(neLint.findings.some((f) => f.ruleId === 'RF-03' && f.criterionId === '1.4.1'), true);
  assert.equal(neLint.findings.some((f) => f.ruleId === 'RF-03' && f.criterionId === '12.1.2'), false);

  // YAML blank sub-scope must mark manualVerified: false
  const yamlAcr = parseOpenAcrYaml(
    'title: BlankScopeTest\nchapters:\n  - num: 1.1.1\n    components:\n      - name: Web\n        level: supports\n      - name: Software\n        level: \n',
    'blank-scope.yaml'
  );
  assert.equal(yamlAcr.entries[0].manualVerified, false);

  // EU hybrid Software-scoped 2.4.2 N/A must be exempt from RF-04
  const euHybrid = lintACR({
    meta: { productName: 'HybridApp', edition: 'EU', wcagVersion: '2.1', productType: 'hybrid', reportDate: '2026-12-01' },
    entries: [
      {
        criterionId: '2.4.2',
        conformance: 'Not Applicable',
        remarks: 'Applies only to non-web software client.',
        manualVerified: true,
        scopeRatings: [{ scope: 'Software', conformance: 'Not Applicable' }],
      },
    ],
  });
  assert.equal(euHybrid.stats.coreNaViolations.includes('2.4.2'), false);

  // Unknown WCAG version label must not assert WCAG 2.2
  const unknownGroups = getCriteriaForEdition('WCAG', { wcagVersion: 'unknown' });
  assert.equal(unknownGroups[0].standard.includes('2.2'), false);
});

await test('A22: Codex adversarial regressions (Does not Supports, 302.1Without, VPAT 2.4 WCAG 2.0, Ricoh N/A ratio, 4.1.1 RF-09)', async () => {
  // 1. "Does not Supports" must NEVER invert to "Supports"
  const dnsPdf = await parsePdfVpat(
    await buildSinglePagePdf([
      '36 460 720 30 re S',
      '36 380 720 80 re S',
      '36 300 720 80 re S',
      '36 220 720 80 re S',
      '270 220 1 270 re S',
      '430 220 1 270 re S',
      'BT /F1 10 Tf',
      '1 0 0 1 36 560 Tm (Product Accessibility Conformance Report) Tj',
      '1 0 0 1 36 545 Tm (Based on VPAT 2.4) Tj',
      '1 0 0 1 36 530 Tm (Applicable Standards: WCAG 2.0 A and AA) Tj',
      '1 0 0 1 40 470 Tm (Criteria) Tj',
      '1 0 0 1 280 470 Tm (Conformance Level) Tj',
      '1 0 0 1 440 470 Tm (Remarks and Explanations) Tj',
      '1 0 0 1 40 420 Tm (1.4.3 Contrast) Tj',
      '1 0 0 1 280 420 Tm (Software: Does not Supports) Tj',
      '1 0 0 1 440 420 Tm (Low contrast UI.) Tj',
      '1 0 0 1 40 340 Tm (302.1Without Vision) Tj',
      '1 0 0 1 280 340 Tm (Supports) Tj',
      '1 0 0 1 440 340 Tm (Screen reader mode supported.) Tj',
      '1 0 0 1 40 260 Tm (504.3 Prompts) Tj',
      '1 0 0 1 280 260 Tm (Does Not Support) Tj',
      '1 0 0 1 440 260 Tm (Authoring prompts missing.) Tj',
      'ET',
    ].join('\n')),
    'codex-r3-reg.pdf'
  );
  assert.equal(dnsPdf.meta.wcagVersion, '2.0');
  assert.equal(dnsPdf.entries.find((e) => e.criterionId === '1.4.3')?.conformance, 'Does Not Support');
  assert.equal(dnsPdf.entries.find((e) => e.criterionId === '302.1')?.conformance, 'Supports');
  assert.equal(dnsPdf.entries.find((e) => e.criterionId === '504.3')?.conformance, 'Does Not Support');

  // 2. Ricoh-style 508 aggregate N/A check excludes exempt 2.4.1/2.4.5/3.2.3/3.2.4 software rows
  const entries10 = Array.from({ length: 10 }, (_, idx) => {
    const id = ['2.4.1', '2.4.5', '3.2.3', '3.2.4', '1.1.1', '1.3.1', '1.4.3', '2.1.1', '3.3.1', '4.1.2'][idx];
    const isExempt = idx < 4;
    const isExtraNa = idx === 4 || idx === 5;
    return {
      criterionId: id,
      conformance: isExempt || isExtraNa ? 'Not Applicable' : 'Supports',
      remarks: isExempt ? 'Software: Criterion does not apply to non-web software.' : 'Verified manually with NVDA + Chrome.',
      manualVerified: true,
    };
  });
  const naLint = lintACR({
    meta: { productName: 'RicohStyle', edition: '508', wcagVersion: '2.0', reportDate: '2026-12-01', evaluationMethods: ['Specialist hardware inspection'] },
    entries: entries10,
  });
  assert.equal(naLint.findings.some((f) => f.ruleId === 'RF-04' && /Excessive/.test(f.title)), false);
  assert.equal(naLint.findings.some((f) => f.ruleId === 'RF-05' && /Automated-Only/.test(f.title)), false);

  // 3. 4.1.1 Partially Supports must NOT trigger RF-09 current remediation roadmap request
  const obsLint = lintACR({
    meta: { productName: 'HistApp', edition: 'WCAG', wcagVersion: '2.1', reportDate: '2026-12-01' },
    entries: [{ criterionId: '4.1.1', conformance: 'Partially Supports', remarks: 'Historical duplicate IDs.', manualVerified: true }],
  });
  assert.equal(obsLint.findings.some((f) => f.ruleId === 'RF-09' && f.criterionId === '4.1.1'), false);
});

console.log(`\nAll ${passed} Adversarial & Invariant QA tests passed.\n`);
