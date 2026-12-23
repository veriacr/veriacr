/**
 * VeriACR Multi-Format Single-Source Exporters (100% Zero-Dependency, Browser + Node Isomorphic)
 * 1. Official-structure VPAT® 2.5Rev .docx (Valid OOXML ZIP with IEEE 802.3 CRC-32)
 * 2. WCAG 2.2 AA Accessible Semantic HTML Report (.html)
 * 3. GSA OpenACR-Compatible Machine-Readable YAML (.yaml)
 */

import { EDITIONS, getCriteriaForEdition, ALL_CRITERIA_MAP } from './catalog.mjs';
import { lintACR } from './engine.mjs';

const TEXT_ENCODER = new TextEncoder();

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function yamlStr(val) {
  const s = String(val ?? '').replace(/\r\n/g, '\n');
  if (s === '') return '""';
  if (/[\n:#{}\[\],&*?|<>=!%@`"'\\]|^\s|\s$/.test(s)) {
    return JSON.stringify(s);
  }
  return s;
}

// ============================================================
// 1. Minimal Zero-Dependency ZIP Writer (STORE method 0, valid CRC-32)
// ============================================================
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = TEXT_ENCODER.encode(file.name);
    const dataBytes = typeof file.content === 'string' ? TEXT_ENCODER.encode(file.content) : file.content;
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true);         // version needed
    lv.setUint16(6, 0x0800, true);     // UTF-8 flag
    lv.setUint16(8, 0, true);          // method: STORE
    lv.setUint16(10, 0, true);         // mod time
    lv.setUint16(12, 0x5821, true);    // mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, dataBytes);

    // Central Directory Header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5821, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    centralParts.push(ch);
    offset += lh.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

// ============================================================
// 2. Official-Structure VPAT® 2.5Rev Word (.docx) Exporter
// ============================================================
function wPara(text, { bold = false, size = 20, color = '1E293B', spacingAfter = 100, style = null } = {}) {
  const pStyle = style ? `<w:pStyle w:val="${style}"/>` : '';
  const rPr = [
    bold ? '<w:b/>' : '',
    `<w:sz w:val="${size}"/>`,
    `<w:szCs w:val="${size}"/>`,
    `<w:color w:val="${color}"/>`,
  ].join('');
  return `<w:p><w:pPr>${pStyle}<w:spacing w:after="${spacingAfter}"/></w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function wCell(text, { width = 3000, fill = null, bold = false, color = '1E293B', size = 18 } = {}) {
  const shd = fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : '';
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shd}<w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr>${wPara(text, { bold, color, size, spacingAfter: 40 })}</w:tc>`;
}

function wTable(headers, rows, colWidths) {
  const tblPr = `<w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/></w:tblBorders></w:tblPr>`;
  const grid = `<w:tblGrid>${colWidths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const headerRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headers
    .map((h, i) => wCell(h, { width: colWidths[i], fill: '0F172A', bold: true, color: 'FFFFFF', size: 18 }))
    .join('')}</w:tr>`;
  const bodyRows = rows
    .map((cells, rIdx) => {
      const bg = rIdx % 2 === 1 ? 'F8FAFC' : null;
      return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells
        .map((c, i) => {
          const val = typeof c === 'object' ? c.text : c;
          const cellFill = typeof c === 'object' && c.fill ? c.fill : bg;
          const cellBold = typeof c === 'object' ? Boolean(c.bold) : i === 0;
          const cellColor = typeof c === 'object' && c.color ? c.color : '1E293B';
          return wCell(val, { width: colWidths[i], fill: cellFill, bold: cellBold, color: cellColor, size: 18 });
        })
        .join('')}</w:tr>`;
    })
    .join('');
  return `<w:tbl>${tblPr}${grid}${headerRow}${bodyRows}</w:tbl>`;
}

export function exportDocxBytes(acr, editionId = null, options = {}) {
  const ed = EDITIONS[editionId || acr?.meta?.edition || 'INT'] || EDITIONS.INT;
  const meta = acr?.meta || {};
  const entryMap = new Map();
  for (const e of Array.isArray(acr?.entries) ? acr.entries : []) {
    if (e && e.criterionId && !entryMap.has(e.criterionId)) entryMap.set(e.criterionId, e);
  }
  const groups = getCriteriaForEdition(ed.id);
  const editionIds = new Set(groups.flatMap((g) => g.criteria.map((c) => c.id)));
  const lint = lintACR(acr, null, null, { edition: ed.id });
  const tier = options.tier || 'pro';
  const brandFooter = options.agencyName
    ? `Prepared by ${options.agencyName}.`
    : tier === 'free'
      ? 'Free Preview Export generated with VeriACR (upgrade at veriacr.com for clean unbranded multi-edition DOCX & Remediation Roadmap).'
      : '';

  const bodyParts = [];

  if (tier === 'free') {
    bodyParts.push(
      wPara('VERIACR FREE PREVIEW — WCAG EDITION ONLY (UPGRADE FOR CLEAN MULTI-EDITION PROCUREMENT EXPORT)', {
        bold: true,
        size: 16,
        color: '92400E',
        spacingAfter: 120,
      })
    );
  }

  // Title block
  bodyParts.push(wPara(`${meta.productName || 'Product'} Accessibility Conformance Report`, { bold: true, size: 34, color: '0F172A', spacingAfter: 60, style: 'Heading1' }));
  bodyParts.push(wPara(`${ed.name} — Based on ITI ${ed.templateLabel}`, { bold: true, size: 22, color: '1D4ED8', spacingAfter: 180 }));

  // Metadata summary table
  const metaRows = [
    ['Name of Product / Version', `${meta.productName || ''} ${meta.productVersion || ''}`.trim()],
    ['Report Date', meta.reportDate || ''],
    ['Vendor / Organization', meta.vendorName || ''],
    ['Contact Information', meta.contactEmail || ''],
    ['Product Description', meta.productDescription || ''],
    ['Applicable Standards / Guidelines', ed.standards.join('; ')],
    [
      'Evaluation Methods Used',
      [
        ...(Array.isArray(meta.evaluationMethods) ? meta.evaluationMethods : [meta.evaluationMethods || '']),
        ...(Array.isArray(meta.assistiveTechMatrix) && meta.assistiveTechMatrix.length
          ? [`Assistive Tech & Environments: ${meta.assistiveTechMatrix.join('; ')}`]
          : []),
      ]
        .filter(Boolean)
        .join(' | '),
    ],
    ['Evaluation Scope URLs', (meta.scopeUrls || []).join(', ') || 'See product description'],
    ['Notes', meta.notes || 'None'],
  ];
  bodyParts.push(wTable(['Field', 'Details'], metaRows, [2800, 6560]));
  bodyParts.push(wPara('', { spacingAfter: 120 }));

  // Official Terms section
  bodyParts.push(wPara('Terms', { bold: true, size: 26, color: '0F172A', spacingAfter: 80, style: 'Heading2' }));
  bodyParts.push(wPara('The terms used in the Conformance Level information are defined as follows (ITI VPAT® 2.5Rev):', { size: 19, spacingAfter: 60 }));
  const termRows = [
    ['Supports', 'The functionality of the product has at least one method that meets the criterion without known defects or meets with equivalent facilitation.'],
    ['Partially Supports', 'Some functionality of the product does not meet the criterion.'],
    ['Does Not Support', 'The majority of product functionality does not meet the criterion.'],
    ['Not Applicable', 'The criterion is not relevant to the product.'],
    ['Not Evaluated', 'The product has not been evaluated against the criterion (used strictly for WCAG Level AAA).'],
  ];
  bodyParts.push(wTable(['Term', 'Definition'], termRows, [2200, 7160]));
  bodyParts.push(wPara('', { spacingAfter: 140 }));

  // Criteria tables by chapter
  const statusColor = (c) => {
    if (c === 'Supports') return { fill: 'ECFDF5', color: '065F46', bold: true };
    if (c === 'Partially Supports') return { fill: 'FFFBEB', color: '92400E', bold: true };
    if (c === 'Does Not Support') return { fill: 'FEF2F2', color: '991B1B', bold: true };
    return { fill: 'F1F5F9', color: '475569', bold: false };
  };

  for (const grp of groups) {
    bodyParts.push(wPara(`${grp.title} (${grp.standard})`, { bold: true, size: 24, color: '0F172A', spacingAfter: 80, style: 'Heading2' }));
    const rows = grp.criteria.map((c) => {
      const e = entryMap.get(c.id) || { conformance: 'Needs Manual Review', remarks: '' };
      const st = statusColor(e.conformance);
      let remText = e.remarks || '';
      if (e.remediation && (e.remediation.targetDate || e.remediation.ticket || e.remediation.workaround)) {
        const parts = [];
        if (e.remediation.workaround) parts.push(`Workaround: ${e.remediation.workaround}`);
        if (e.remediation.targetDate) parts.push(`Target Fix: ${e.remediation.targetDate}`);
        if (e.remediation.ticket) parts.push(`Tracking: ${e.remediation.ticket}`);
        remText = `${remText} [${parts.join(' | ')}]`.trim();
      }
      return [
        { text: `${c.id} ${c.name}${c.level ? ` (Level ${c.level})` : ''}`, bold: true },
        { text: e.conformance, ...st },
        { text: remText, bold: false },
      ];
    });
    bodyParts.push(wTable(['Criteria', 'Conformance Level', 'Remarks and Explanations'], rows, [2800, 1860, 4700]));
    bodyParts.push(wPara('', { spacingAfter: 160 }));
  }

  // Remediation Roadmap summary (scoped strictly to criteria in the active edition)
  const roadmapItems = [...entryMap.values()].filter(
    (e) => editionIds.has(e.criterionId) && (e.conformance === 'Partially Supports' || e.conformance === 'Does Not Support')
  );
  if (roadmapItems.length > 0) {
    bodyParts.push(wPara('Accessibility Remediation Roadmap', { bold: true, size: 24, color: '0F172A', spacingAfter: 80, style: 'Heading2' }));
    const rmRows = roadmapItems.map((e) => {
      const sc = ALL_CRITERIA_MAP.get(e.criterionId);
      return [
        `${e.criterionId} ${sc?.name || ''}`,
        e.conformance,
        e.remediation?.targetDate || 'TBD',
        e.remediation?.ticket || '-',
        e.remediation?.workaround || e.remarks || '',
      ];
    });
    bodyParts.push(wTable(['Criterion', 'Status', 'Target Date', 'Ticket', 'Workaround / Plan'], rmRows, [2100, 1500, 1200, 1060, 3500]));
    bodyParts.push(wPara('', { spacingAfter: 140 }));
  }

  // Legal / Attribution Footer
  bodyParts.push(wPara('Legal Notice & Attribution', { bold: true, size: 22, color: '0F172A', spacingAfter: 60, style: 'Heading2' }));
  const legalDetail =
    tier === 'free'
      ? `This Accessibility Conformance Report (ACR) is structured on the ITI ${ed.templateLabel} format. "Voluntary Product Accessibility Template" and "VPAT" are registered service marks of the Information Technology Industry Council (ITI). ${brandFooter} (Pre-flight Procurement Score: ${lint.score}/100 — ${lint.verdict}).`
      : `This Accessibility Conformance Report (ACR) is structured on the ITI ${ed.templateLabel} format. "Voluntary Product Accessibility Template" and "VPAT" are registered service marks of the Information Technology Industry Council (ITI).${brandFooter ? ' ' + brandFooter : ''}`;
  bodyParts.push(wPara(legalDetail, { size: 17, color: '475569', spacingAfter: 100 }));

  const docTitle = `${meta.productName || 'Product'} ${meta.productVersion || ''} Accessibility Conformance Report (${ed.name})`.replace(/\s+/g, ' ').trim();
  const docCreator = options.agencyName || meta.vendorName || 'Vendor';
  const createdIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="20"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
</w:styles>`;

  const corePropsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(docTitle)}</dc:title>
  <dc:creator>${escapeXml(docCreator)}</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${createdIso}</dcterms:created>
</cp:coreProperties>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return createZip([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'docProps/core.xml', content: corePropsXml },
    { name: 'word/_rels/document.xml.rels', content: docRelsXml },
    { name: 'word/styles.xml', content: stylesXml },
    { name: 'word/document.xml', content: documentXml },
  ]);
}

// ============================================================
// 3. Accessible Semantic HTML Report Exporter (WCAG 2.2 AA Compliant)
// ============================================================
export function exportAccessibleHtml(acr, editionId = null, options = {}) {
  const ed = EDITIONS[editionId || acr?.meta?.edition || 'INT'] || EDITIONS.INT;
  const meta = acr?.meta || {};
  const entryMap = new Map();
  for (const e of Array.isArray(acr?.entries) ? acr.entries : []) {
    if (e && e.criterionId && !entryMap.has(e.criterionId)) entryMap.set(e.criterionId, e);
  }
  const groups = getCriteriaForEdition(ed.id);
  const lint = lintACR(acr, null, null, { edition: ed.id });
  const agencyNote = options.agencyName
    ? ` Prepared by ${escapeHtml(options.agencyName)}.`
    : '';

  const badgeClass = (c) => {
    if (c === 'Supports') return 'badge-supports';
    if (c === 'Partially Supports') return 'badge-partial';
    if (c === 'Does Not Support') return 'badge-fail';
    return 'badge-na';
  };

  const tablesHtml = groups
    .map((grp) => {
      const rows = grp.criteria
        .map((c) => {
          const e = entryMap.get(c.id) || { conformance: 'Needs Manual Review', remarks: '' };
          const remMeta =
            e.remediation && (e.remediation.targetDate || e.remediation.ticket || e.remediation.workaround)
              ? `<div class="rem-meta">${
                  e.remediation.workaround ? `<strong>Workaround:</strong> ${escapeHtml(e.remediation.workaround)} ` : ''
                }${e.remediation.targetDate ? `<strong>Target Fix:</strong> ${escapeHtml(e.remediation.targetDate)} ` : ''}${
                  e.remediation.ticket ? `<strong>Ticket:</strong> <code>${escapeHtml(e.remediation.ticket)}</code>` : ''
                }</div>`
              : '';
          return `<tr>
            <th scope="row">${escapeHtml(c.id)} ${escapeHtml(c.name)}${c.level ? ` <span class="lvl">(Level ${escapeHtml(c.level)})</span>` : ''}</th>
            <td><span class="badge ${badgeClass(e.conformance)}">${escapeHtml(e.conformance)}</span></td>
            <td>${escapeHtml(e.remarks || '')}${remMeta}</td>
          </tr>`;
        })
        .join('\n');

      return `<section aria-labelledby="sec-${grp.id}">
        <h2 id="sec-${grp.id}">${escapeHtml(grp.title)} <span class="std">${escapeHtml(grp.standard)}</span></h2>
        <div class="table-wrap">
          <table>
            <caption>${escapeHtml(grp.title)} conformance evaluation results</caption>
            <thead>
              <tr>
                <th scope="col">Criteria</th>
                <th scope="col">Conformance Level</th>
                <th scope="col">Remarks and Explanations</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(meta.productName || 'Product')} ${escapeHtml(meta.productVersion || '')} — Accessibility Conformance Report (${escapeHtml(ed.name)})</title>
  <style>
    :root { --bg: #ffffff; --fg: #0f172a; --muted: #475569; --border: #cbd5e1; --accent: #1d4ed8; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: var(--fg); background: var(--bg); line-height: 1.55; }
    .skip-link { position: absolute; left: -9999px; top: 0; background: #0f172a; color: #fff; padding: 10px 16px; z-index: 100; }
    .skip-link:focus { left: 12px; top: 12px; outline: 3px solid #f59e0b; }
    header { background: #0f172a; color: #f8fafc; padding: 28px 24px; border-bottom: 4px solid var(--accent); }
    header .inner, main, footer { max-width: 1080px; margin: 0 auto; padding-left: 24px; padding-right: 24px; }
    h1 { margin: 0 0 6px; font-size: 1.85rem; }
    .subtitle { margin: 0; color: #cbd5e1; font-size: 1rem; }
    main { padding-top: 28px; padding-bottom: 48px; }
    h2 { margin-top: 36px; border-bottom: 2px solid #e2e8f0; padding-bottom: 6px; font-size: 1.3rem; }
    .std { font-size: 0.85rem; font-weight: 500; color: var(--muted); }
    .meta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 18px; margin-bottom: 24px; }
    .meta-item dt { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); font-weight: 700; }
    .meta-item dd { margin: 4px 0 0; font-size: 0.95rem; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 0.92rem; }
    caption { text-align: left; font-size: 0.85rem; color: var(--muted); margin-bottom: 6px; }
    th, td { border: 1px solid var(--border); padding: 10px 12px; text-align: left; vertical-align: top; }
    thead th { background: #0f172a; color: #ffffff; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    .badge { display: inline-block; padding: 3px 9px; border-radius: 999px; font-weight: 700; font-size: 0.8rem; white-space: nowrap; }
    .badge-supports { background: #dcfce7; color: #14532d; }
    .badge-partial { background: #fef3c7; color: #78350f; }
    .badge-fail { background: #fee2e2; color: #7f1d1d; }
    .badge-na { background: #e2e8f0; color: #334155; }
    .lvl { color: var(--muted); font-weight: 400; font-size: 0.84rem; }
    .rem-meta { margin-top: 6px; padding: 6px 8px; background: #fffbeb; border-left: 3px solid #d97706; font-size: 0.84rem; color: #78350f; }
    footer { border-top: 1px solid var(--border); padding-top: 18px; padding-bottom: 36px; font-size: 0.85rem; color: var(--muted); }
    @media print { header { background: #fff; color: #000; border-bottom: 2px solid #000; } .subtitle { color: #333; } }
  </style>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <header>
    <div class="inner">
      <h1>${escapeHtml(meta.productName || 'Product')} Accessibility Conformance Report</h1>
      <p class="subtitle">${escapeHtml(ed.name)} — Based on ITI ${escapeHtml(ed.templateLabel)} · Version ${escapeHtml(meta.productVersion || 'N/A')} · ${escapeHtml(meta.reportDate || '')}</p>
    </div>
  </header>
  <main id="main-content">
    <section aria-labelledby="sec-meta">
      <h2 id="sec-meta">Product &amp; Evaluation Summary</h2>
      <dl class="meta-grid">
        <div class="meta-item"><dt>Vendor</dt><dd>${escapeHtml(meta.vendorName || 'N/A')}</dd></div>
        <div class="meta-item"><dt>Accessibility Contact</dt><dd>${escapeHtml(meta.contactEmail || 'N/A')}</dd></div>
        <div class="meta-item"><dt>Applicable Standards</dt><dd>${escapeHtml(ed.standards.join(', '))}</dd></div>
        <div class="meta-item"><dt>Report Date</dt><dd>${escapeHtml(meta.reportDate || 'Not specified')}</dd></div>
        <div class="meta-item"><dt>Evaluation Methods</dt><dd>${escapeHtml((meta.evaluationMethods || []).join(' '))}</dd></div>
        <div class="meta-item"><dt>Assistive Tech Matrix</dt><dd>${escapeHtml((meta.assistiveTechMatrix || []).join('; ') || 'Not specified')}</dd></div>
      </dl>
      <p><strong>Product Description:</strong> ${escapeHtml(meta.productDescription || '')}</p>
      <p><strong>Notes:</strong> ${escapeHtml(meta.notes || '')}</p>
    </section>
    ${tablesHtml}
  </main>
  <footer>
    <p>Structured on ITI ${escapeHtml(ed.templateLabel)}. "Voluntary Product Accessibility Template" and "VPAT" are registered service marks of the Information Technology Industry Council (ITI).${agencyNote}</p>
  </footer>
</body>
</html>`;
}

// ============================================================
// 4. Machine-Readable OpenACR-Compatible YAML Exporter
// ============================================================
export function exportOpenAcrYaml(acr, editionId = null) {
  const ed = EDITIONS[editionId || acr?.meta?.edition || 'INT'] || EDITIONS.INT;
  const meta = acr?.meta || {};
  const entryMap = new Map();
  for (const e of Array.isArray(acr?.entries) ? acr.entries : []) {
    if (e && e.criterionId && !entryMap.has(e.criterionId)) entryMap.set(e.criterionId, e);
  }
  const groups = getCriteriaForEdition(ed.id);

  const lines = [
    '# Machine-readable Accessibility Conformance Report (OpenACR-compatible YAML)',
    `title: ${yamlStr(`${meta.productName || 'Product'} Accessibility Conformance Report`)}`,
    'catalog: 2.5Rev-edition-wcag-508-en301549',
    `edition: ${yamlStr(ed.id)}`,
    'product:',
    `  name: ${yamlStr(meta.productName || '')}`,
    `  version: ${yamlStr(meta.productVersion || '')}`,
    `  description: ${yamlStr(meta.productDescription || '')}`,
    'vendor:',
    `  name: ${yamlStr(meta.vendorName || '')}`,
    `  contact_email: ${yamlStr(meta.contactEmail || '')}`,
    `report_date: ${yamlStr(meta.reportDate || '')}`,
    `notes: ${yamlStr(meta.notes || '')}`,
    'evaluation_methods_used:',
    ...(Array.isArray(meta.evaluationMethods) && meta.evaluationMethods.length
      ? meta.evaluationMethods.map((m) => `  - ${yamlStr(m)}`)
      : ['  - ""']),
    'assistive_tech_matrix:',
    ...(Array.isArray(meta.assistiveTechMatrix) && meta.assistiveTechMatrix.length
      ? meta.assistiveTechMatrix.map((m) => `  - ${yamlStr(m)}`)
      : ['  - ""']),
    'chapters:',
  ];

  for (const grp of groups) {
    lines.push(`  ${grp.id}:`);
    lines.push(`    title: ${yamlStr(grp.title)}`);
    lines.push('    criteria:');
    for (const c of grp.criteria) {
      const e = entryMap.get(c.id) || { conformance: 'Needs Manual Review', remarks: '' };
      lines.push(`      - num: ${yamlStr(c.id)}`);
      lines.push(`        name: ${yamlStr(c.name)}`);
      lines.push(`        level: ${yamlStr(c.level || grp.standard)}`);
      lines.push(`        conformance: ${yamlStr(e.conformance)}`);
      lines.push(`        remarks: ${yamlStr(e.remarks || '')}`);
      if (e.remediation && (e.remediation.targetDate || e.remediation.ticket || e.remediation.workaround)) {
        lines.push('        remediation:');
        lines.push(`          target_date: ${yamlStr(e.remediation.targetDate || '')}`);
        lines.push(`          ticket: ${yamlStr(e.remediation.ticket || '')}`);
        lines.push(`          workaround: ${yamlStr(e.remediation.workaround || '')}`);
      }
    }
  }

  return lines.join('\n') + '\n';
}
