/**
 * VeriACR Importers (100% Zero-Dependency, Browser + Node v20+ Isomorphic)
 * 1. Real Microsoft Word (.docx) VPAT® 2.4 / 2.5 / 2.5Rev Parser (STORE + DEFLATE)
 * 2. GSA OpenACR & VeriACR YAML Parser
 *
 * Honesty Principle: Importers NEVER fabricate missing rows and NEVER silently swallow duplicate rows.
 * Returned `entries[]` faithfully reflects what existed in the source file so `lintACR` and `diffACRs`
 * can detect empty tables, missing required criteria, and duplicate/conflicting rows accurately.
 */

import {
  ALL_CRITERIA_MAP,
  HEADING_PLACEHOLDER_PATTERN,
  OFFICIAL_CROSS_REFERENCE_PATTERN,
  isRecognizedOutOfSubsetCriterionId,
} from './catalog.mjs';

const TEXT_DECODER = new TextDecoder('utf-8');

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\u00a0/g, ' ');
}

async function decompressStreamBytes(format, compressedBytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is required to decompress files.');
  }
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  // Await writer and reader concurrently so truncated zlib streams never trigger unhandled rejections in Node.
  const writePromise = (async () => {
    await writer.write(compressedBytes);
    await writer.close();
  })();
  writePromise.catch(() => {});

  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await writePromise;

  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function inflateRaw(compressedBytes) {
  return decompressStreamBytes('deflate-raw', compressedBytes);
}

export async function extractZipEntry(bufferOrBytes, targetName) {
  const bytes = bufferOrBytes instanceof Uint8Array ? bufferOrBytes : new Uint8Array(bufferOrBytes);
  if (bytes.length < 22) {
    throw new Error('Invalid .docx archive: file is too small or empty.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const minPos = Math.max(0, bytes.length - 65557);
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) {
    throw new Error('Invalid .docx archive: ZIP End of Central Directory not found.');
  }

  const cdEntries = view.getUint16(eocdPos + 10, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);
  let pos = cdOffset;

  for (let i = 0; i < cdEntries; i++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);

    const name = TEXT_DECODER.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (name === targetName) {
      if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
        throw new Error(`Corrupt local header for ${targetName}`);
      }
      const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      if (dataStart + compSize > bytes.length) {
        throw new Error(`Truncated ZIP payload for ${targetName}`);
      }
      const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

      if (method === 0) return rawSlice;
      if (method === 8) return await inflateRaw(rawSlice);
      throw new Error(`Unsupported ZIP compression method ${method} in .docx`);
    }
  }

  return null;
}

function extractParagraphText(xmlFragment) {
  const paras = [];
  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pm;
  while ((pm = pRegex.exec(xmlFragment)) !== null) {
    const inner = pm[1].replace(/<w:br\b[^>]*\/>/g, '\n').replace(/<w:tab\b[^>]*\/>/g, ' ');
    let line = '';
    const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let tm;
    while ((tm = tRegex.exec(inner)) !== null) {
      line += decodeXmlEntities(tm[1]);
    }
    const trimmed = line.replace(/[ \t]+/g, ' ').trim();
    if (trimmed) paras.push(trimmed);
  }
  return paras.join('\n').trim();
}

function parseDocxTablesAndParagraphs(docXml) {
  const tables = [];
  const tblRegex = /<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/g;
  let tm;
  while ((tm = tblRegex.exec(docXml)) !== null) {
    const rows = [];
    const trRegex = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
    let rm;
    while ((rm = trRegex.exec(tm[1])) !== null) {
      const cells = [];
      const tcRegex = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
      let cm;
      while ((cm = tcRegex.exec(rm[1])) !== null) {
        cells.push(extractParagraphText(cm[1]));
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length > 0) tables.push(rows);
  }

  const withoutTables = docXml.replace(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>/g, '');
  const topParagraphs = [];
  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pm;
  while ((pm = pRegex.exec(withoutTables)) !== null) {
    let line = '';
    const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let tm2;
    while ((tm2 = tRegex.exec(pm[1])) !== null) {
      line += decodeXmlEntities(tm2[1]);
    }
    const clean = line.replace(/\s+/g, ' ').trim();
    if (clean) topParagraphs.push(clean);
  }

  return { tables, topParagraphs };
}

function parseConformanceCell(rawCell, { preserveNA = true } = {}) {
  const raw = String(rawCell || '').replace(/\u0000/g, '').trim();
  if (!raw) return { conformance: '', rawConformance: '', scopeRatings: [] };

  const collapsed = raw.replace(/\s+/g, ' ').trim();
  const seeWcagIfNoteMatch = /^(See\s+WCAG\s+2\.(?:0|1|2|x)\s+section)\s*\(If\b[^)]*\)$/i.exec(collapsed);
  if (seeWcagIfNoteMatch) {
    return { conformance: seeWcagIfNoteMatch[1], rawConformance: collapsed, scopeRatings: [] };
  }
  if (
    OFFICIAL_CROSS_REFERENCE_PATTERN.test(collapsed) ||
    HEADING_PLACEHOLDER_PATTERN.test(collapsed) ||
    /^See\s+WCAG\s+2\.(?:0|1|2|x)(?:\s+section)?\b/i.test(collapsed)
  ) {
    return { conformance: collapsed, rawConformance: collapsed, scopeRatings: [] };
  }

  const normalizeSingleToken = (val) => {
    const clean = String(val || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    const seeMatch = /^(See\s+WCAG\s+2\.(?:0|1|2|x)\s+section)\s*\(If\b[^)]*\)$/i.exec(clean);
    if (seeMatch) return seeMatch[1];
    if (
      OFFICIAL_CROSS_REFERENCE_PATTERN.test(clean) ||
      HEADING_PLACEHOLDER_PATTERN.test(clean) ||
      /^See\s+WCAG\s+2\.(?:0|1|2|x)(?:\s+section)?\b/i.test(clean)
    ) {
      return clean;
    }

    const rx =
      /(?:\bDoes\s*Not\s*Supports?(?:ed)?\b|\bNot\s+Supports?(?:ed)?\b|\bPartially\s*Supports?(?:ed)?\b|\bSupports?\s*\(\s*with\s+exceptions?\s*\)|\bSupports?\s+with\s+exceptions?\b|\bNot\s*Applicable\b|\bNot\s*Evaluated\b|\bSupports?\b|\bSupported\b|\bN\s*\/\s*A\b)/gi;
    const mapped = [];
    let m;
    while ((m = rx.exec(clean)) !== null) {
      const low = m[0].replace(/\s+/g, ' ').toLowerCase();
      if (low.startsWith('does not support') || low.startsWith('not support')) mapped.push('Does Not Support');
      else if (low.startsWith('partially support') || low.includes('exception')) mapped.push('Partially Supports');
      else if (low === 'not applicable') mapped.push('Not Applicable');
      else if (low === 'not evaluated') mapped.push('Not Evaluated');
      else if (/^n\s*\/\s*a$/.test(low)) mapped.push(preserveNA ? 'N/A' : 'Not Applicable');
      else if (low.startsWith('support')) mapped.push('Supports');
    }
    if (mapped.length > 0) return worstConformance(mapped);
    return clean;
  };

  const scopeRx =
    /(?:^|(?<=[\s:]))(Web(?:\s+(?:Content|App(?:lication)?))?|Software|Desktop(?:\s+App(?:lication)?)?|Mobile(?:\s+App(?:lication)?)?|Electronic\s+Doc(?:ument)?s?|Closed(?:\s+Functionality(?:\s+Products?|\s+Software)?)?|Open\s+Functionality(?:\s+Software)?|Authoring\s+Tools?|Hardware)\s*:/gi;
  const matches = [...raw.matchAll(scopeRx)];
  if (matches.length > 0) {
    const scopeRatings = [];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const scope = m[1].replace(/\s+/g, ' ').trim();
      const start = m.index + m[0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index : raw.length;
      const slice = raw.slice(start, end).replace(/\s+/g, ' ').trim();
      const conf = normalizeSingleToken(slice);
      scopeRatings.push({ scope, conformance: conf, rawConformance: slice });
    }
    if (scopeRatings.length > 0) {
      const evaluated = scopeRatings.map((s) => s.conformance).filter(Boolean);
      const hasBlankScope = scopeRatings.some((s) => !s.conformance);
      const nextConformance =
        evaluated.length === 0 || (hasBlankScope && evaluated.every((c) => c === 'Not Evaluated'))
          ? 'Needs Manual Review'
          : worstConformance(evaluated);
      return {
        conformance: nextConformance,
        rawConformance: collapsed,
        scopeRatings,
      };
    }
  }

  const single = normalizeSingleToken(raw);
  return { conformance: single, rawConformance: collapsed, scopeRatings: [] };
}

function normalizeConformanceFromCell(rawCell) {
  return parseConformanceCell(rawCell, { preserveNA: true }).conformance;
}

const WCAG22_ONLY_IDS = new Set(['2.4.11', '2.5.7', '2.5.8', '3.2.6', '3.3.7', '3.3.8']);
const WCAG21_ONLY_IDS = new Set(['1.3.4', '1.3.5', '1.4.10', '1.4.11', '1.4.12', '1.4.13', '2.1.4', '2.5.1', '2.5.2', '2.5.3', '2.5.4', '4.1.3']);

function detectWcagVersionFromSources(headerText = '', entries = []) {
  const txt = String(headerText || '').replace(
    /\b(?:not|no|excluding|excludes?|does\s+not\s+(?:include|cover|claim))\s+(?:[a-z]+\s+){0,2}WCAG\s*2\.2\b/gi,
    ''
  );
  const isPopulated = (e) => {
    const c = String(e?.conformance || '').trim();
    return Boolean(c && c !== 'Needs Manual Review');
  };
  const has22PopulatedRow = entries.some((e) => e && WCAG22_ONLY_IDS.has(String(e.criterionId ?? '').trim()) && isPopulated(e));
  const has21PopulatedRow = entries.some((e) => e && WCAG21_ONLY_IDS.has(String(e.criterionId ?? '').trim()) && isPopulated(e));

  const has22No = /Web\s+Content\s+Accessibility\s+Guidelines\s+2\.2[\s\S]{0,160}Level\s+A\s*[\(\-: ]*No\b/i.test(txt);
  const has22Yes = /Web\s+Content\s+Accessibility\s+Guidelines\s+2\.2[\s\S]{0,160}Level\s+A\s*[\(\-: ]*Yes\b/i.test(txt);
  const has21Yes = /Web\s+Content\s+Accessibility\s+Guidelines\s+2\.1[\s\S]{0,160}Level\s+A\s*[\(\-: ]*Yes\b/i.test(txt);
  const has21No = /Web\s+Content\s+Accessibility\s+Guidelines\s+2\.1[\s\S]{0,160}Level\s+A\s*[\(\-: ]*No\b/i.test(txt);
  const has20Yes = /Web\s+Content\s+Accessibility\s+Guidelines\s+2\.0[\s\S]{0,160}Level\s+A\s*[\(\-: ]*Yes\b/i.test(txt);

  if (has22Yes) return '2.2';
  if (!has22No && (has22PopulatedRow || /\bWCAG\s*2\.2\b/i.test(txt))) return '2.2';
  if (has21Yes) return '2.1';
  if (!has21No && (has21PopulatedRow || /\bWCAG\s*2\.1\b/i.test(txt))) return '2.1';
  if (has20Yes || (/\bWCAG\s*2\.0\b/i.test(txt) && !/\bWCAG\s*2\.[12]\b/i.test(txt))) {
    return '2.0';
  }
  if (!has21No && /\bVPAT[^\n]*2\.4\b/i.test(txt)) return '2.1';
  return 'unknown';
}

function detectEditionFromSources(headerText = '', entries = []) {
  const txt = String(headerText || '');
  const has508Row = entries.some((e) => /^(?:302|4\d\d|50[1-4]|602|603|702)(?:\.|$)/.test(String(e?.criterionId || '').trim()));
  const hasEuRow = entries.some((e) => /^(?:4\.2|[5-9]\.|10\.|11\.|12\.|13\.)/.test(String(e?.criterionId || '').trim()));
  const has508No = /\bRevised\s+Section\s+508[\s\S]{0,160}\bNo\b/i.test(txt);
  const hasEuNo = /\bEN\s*301\s*549[\s\S]{0,160}\bNo\b/i.test(txt);
  const has508Hdr = !has508No && /\bRevised\s+Section\s+508\s+Edition\b|Revised\s+Section\s+508[^\n]{0,80}\(Yes\)/i.test(txt);
  const hasEuHdr = !hasEuNo && /\b(?:EU|EN\s*301\s*549)\s+Edition\b|EN\s*301\s*549[^\n]{0,80}\(Yes\)/i.test(txt);
  const hasIntHdr = /\bInternational\s+Edition\b/i.test(txt);

  if ((has508Row || has508Hdr) && (hasEuRow || hasEuHdr)) return 'INT';
  if (hasIntHdr && (has508Row || hasEuRow)) return 'INT';
  if (has508Row || has508Hdr) return '508';
  if (hasEuRow || hasEuHdr) return 'EU';
  if (hasIntHdr) return (has508No || (entries.length > 0 && !has508Row && !hasEuRow)) ? 'WCAG' : 'INT';
  return 'WCAG';
}

function extractCriterionId(firstCell, { allowOutOfSubset = false } = {}) {
  const s = String(firstCell || '').trim().replace(/^(\d{1,3})\s*\.\s*(\d{1,2})(?:\s*\.\s*(\d{1,2}))?(?![\d.])/, (_, a, b, c) =>
    c !== undefined ? `${a}.${b}.${c}` : `${a}.${b}`
  );
  const m = /^(?:SC\s+)?(\d{1,3}(?:\.\d{1,2}){0,5})(?![\d.])/i.exec(s);
  if (!m) return null;
  const candidate = m[1];
  if (ALL_CRITERIA_MAP.has(candidate)) return candidate;
  if (allowOutOfSubset && isRecognizedOutOfSubsetCriterionId(candidate)) return candidate;
  return null;
}

function extractAnyStandardId(firstCell) {
  const s = String(firstCell || '').trim();
  const m = /^(?:SC\s+)?(\d{1,3}\.\d{1,2}(?:\.\d{1,2}){0,4})(?![\d.])/i.exec(s);
  return m ? m[1] : null;
}

function parseRemediationInline(remarksText) {
  const raw = String(remarksText || '');
  const ticketMatch = /\b(?:Tracking|Ticket|Issue|Jira)\s*[:#]?\s*([A-Z]{1,10}-?\d{2,7}|[A-Z0-9_-]{3,})/i.exec(raw) ||
    /\b([A-Z]{2,8}-\d{2,6})\b/.exec(raw);
  const dateMatch = /\b(?:Target\s*Fix|Target\s*Date|ETA|Fixed\s+in|Planned\s+for|Scheduled\s+for)\s*[:\s-]*([0-9]{4}-[0-9Q]{2}(?:-[0-9]{2})?|Q[1-4]\s+20\d{2}|20\d{2}\s+Q[1-4]|v?\d+\.\d+(?:\.\d+)?)/i.exec(raw) ||
    /\b(202\d-[01]\d(?:-[0-3]\d)?|202\d-Q[1-4]|Q[1-4]\s+202\d)\b/i.exec(raw);
  const waMatch = /\bWorkaround\s*:\s*([^|\]]+)/i.exec(raw) ||
    /\b(?:workaround|alternative\s+method|keyboard\s+shortcut\s+available)\b[^.]{0,120}/i.exec(raw);
  if (!ticketMatch && !dateMatch && !waMatch) return null;
  return {
    ticket: ticketMatch ? ticketMatch[1].trim() : '',
    targetDate: dateMatch ? dateMatch[1].trim() : '',
    workaround: waMatch ? (waMatch[1] || waMatch[0]).trim() : '',
  };
}

function parseDateBestEffort(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  // European DD.MM.YYYY (e.g., 27.08.2024)
  m = /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  // US M/D/YYYY (e.g., 2/10/2021)
  m = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(s);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const months = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  m = /\b([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})\b/.exec(s);
  if (m && months[m[1].toLowerCase()]) {
    return `${m[3]}-${String(months[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  m = /\b(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})\b/.exec(s);
  if (m && months[m[2].toLowerCase()]) {
    return `${m[3]}-${String(months[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = /\b([A-Za-z]+)\s+(\d{4})\b/.exec(s);
  if (m && months[m[1].toLowerCase()]) {
    return `${m[2]}-${String(months[m[1].toLowerCase()]).padStart(2, '0')}-01`;
  }
  return s;
}

function summarizeDuplicates(entries) {
  const byId = new Map();
  for (const e of entries) {
    if (!byId.has(e.criterionId)) byId.set(e.criterionId, []);
    byId.get(e.criterionId).push(e.conformance);
  }
  const duplicates = [];
  for (const [criterionId, statuses] of byId.entries()) {
    if (statuses.length > 1) {
      const uniq = [...new Set(statuses)];
      duplicates.push({
        criterionId,
        count: statuses.length,
        statuses: uniq,
        conflicting: uniq.length > 1,
      });
    }
  }
  return duplicates;
}

/**
 * Parse a real Microsoft Word (.docx) VPAT / ACR file into VeriACR schema.
 * Preserves exact parsed rows (never fabricates missing rows, never swallows duplicates).
 */
export async function parseDocxVpat(bufferOrBytes, filename = 'uploaded-vpat.docx') {
  const docBytes = await extractZipEntry(bufferOrBytes, 'word/document.xml');
  if (!docBytes) {
    throw new Error('Not a valid Word .docx file: word/document.xml was not found.');
  }
  const docXml = TEXT_DECODER.decode(docBytes);
  const { tables, topParagraphs } = parseDocxTablesAndParagraphs(docXml);

  const meta = {
    productName: '',
    productVersion: '',
    reportDate: '',
    vendorName: '',
    contactEmail: '',
    productDescription: '',
    edition: 'WCAG',
    scopeUrls: [],
    evaluationMethods: [],
    assistiveTechMatrix: [],
    notes: '',
  };

  for (let i = 0; i < topParagraphs.length; i++) {
    const line = topParagraphs[i];
    const next = topParagraphs[i + 1] || '';

    const kv = (labelRegex) => {
      const m = labelRegex.exec(line);
      if (!m) return null;
      const inline = line.slice(m[0].length).replace(/^[:\s-]+/, '').trim();
      return inline || next;
    };

    if (!meta.productName && /^Name of Product\/?Version/i.test(line)) {
      const val = kv(/^Name of Product\/?Version/i) || '';
      const vm = /\bv?(\d+\.\d+(?:\.\d+)?)\b/.exec(val);
      meta.productName = vm ? val.replace(vm[0], '').trim() : val;
      if (vm) meta.productVersion = vm[1];
    } else if (!meta.reportDate && /^Report Date/i.test(line)) {
      meta.reportDate = parseDateBestEffort(kv(/^Report Date/i));
    } else if (!meta.productDescription && /^Product Description/i.test(line)) {
      meta.productDescription = kv(/^Product Description/i) || '';
    } else if (!meta.contactEmail && /^Contact Information/i.test(line)) {
      const contact = kv(/^Contact Information/i) || '';
      const em = /[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/.exec(contact);
      if (em) meta.contactEmail = em[0];
    } else if (/^Evaluation Methods Used/i.test(line)) {
      const val = kv(/^Evaluation Methods Used/i);
      if (val) meta.evaluationMethods.push(val);
    } else if (!meta.notes && /^Notes\b/i.test(line)) {
      meta.notes = kv(/^Notes\b/i) || '';
    }
  }

  if (!meta.productName && topParagraphs[0]) {
    meta.productName = topParagraphs[0].replace(/Accessibility Conformance Report/i, '').trim() || filename.replace(/\.docx$/i, '');
  }

  const parsedEntries = [];
  let saw508 = false;
  let sawEu = false;

  const hasFullRemarksTable = tables.some((t) =>
    (t[0] || []).some((h) => /remark|explanation/i.test(String(h || '')))
  );

  for (const rows of tables) {
    // Skip Remediation Roadmap or Conformance Summary-only tables so they aren't double-counted as duplicates!
    const headerCells = (rows[0] || []).map((c) => c.toLowerCase().trim());
    const isRoadmapTable =
      headerCells.some((h) => h.includes('target date')) &&
      headerCells.some((h) => h.includes('ticket') || h.includes('workaround'));
    if (isRoadmapTable) continue;

    const hasRemarksCol = headerCells.some((h) => h.includes('remark') || h.includes('explanation'));
    const levelColIdx = headerCells.findIndex((h) => h === 'level' || h.includes('wcag level'));
    const evalColIdx = headerCells.findIndex((h) => h.includes('conformance') || h.includes('evaluation'));
    if (levelColIdx === 1 && evalColIdx >= 2 && !hasRemarksCol && hasFullRemarksTable) {
      continue;
    }
    const confCol = evalColIdx >= 1 ? evalColIdx : 1;
    const remCol = confCol + 1;

    for (const cells of rows) {
      if (cells.length === 2) {
        const key = cells[0].toLowerCase();
        const val = cells[1].trim();
        if (!val) continue;
        if (key.includes('name of product')) {
          const vm = /\bv?(\d+\.\d+(?:\.\d+)?)\b/.exec(val);
          meta.productName = vm ? val.replace(vm[0], '').trim() : val;
          if (vm) meta.productVersion = vm[1];
        } else if (key.includes('report date')) {
          meta.reportDate = parseDateBestEffort(val);
        } else if (key.includes('vendor') || key.includes('organization') || key.includes('company')) {
          meta.vendorName = val;
        } else if (key.includes('contact')) {
          const em = /[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/.exec(val);
          if (em) meta.contactEmail = em[0];
        } else if (key.includes('product description')) {
          meta.productDescription = val;
        } else if (key.includes('evaluation methods')) {
          meta.evaluationMethods.push(val);
        } else if (key.includes('scope url')) {
          meta.scopeUrls = val.split(/[,\n]+/).map((s) => s.trim()).filter((s) => /^https?:\/\//i.test(s));
        } else if (key === 'notes') {
          meta.notes = val;
        }
        continue;
      }

      if (cells.length >= 3) {
        const criterionId = extractCriterionId(cells[0], { allowOutOfSubset: true });
        if (!criterionId) continue;
        if (/^(302|602|603)\./.test(criterionId)) saw508 = true;
        if (/^12\./.test(criterionId)) sawEu = true;

        const parsedConf = parseConformanceCell(cells[confCol], { preserveNA: true });
        const conformance = parsedConf.conformance;
        const remarks = (cells[remCol] || '').trim();
        const remediation = parseRemediationInline(remarks);

        const entry = {
          criterionId,
          conformance,
          remarks,
          remediation,
          autoEvidence: null,
          manualVerified: conformance !== 'Needs Manual Review' && conformance !== '',
        };
        if (parsedConf.scopeRatings.length > 0) entry.scopeRatings = parsedConf.scopeRatings;
        if (parsedConf.rawConformance && parsedConf.rawConformance !== conformance) {
          entry.rawConformance = parsedConf.rawConformance;
        }
        parsedEntries.push(entry);
      }
    }
  }

  if (!meta.contactEmail) {
    const joined = topParagraphs.slice(0, 25).join(' ');
    const em = /[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/.exec(joined);
    if (em) meta.contactEmail = em[0];
  }
  if (!meta.vendorName && meta.contactEmail) {
    const domain = meta.contactEmail.split('@')[1] || '';
    const base = domain.split('.')[0] || '';
    if (base && !['gmail', 'outlook', 'yahoo', 'hotmail', 'icloud', '163', 'qq'].includes(base.toLowerCase())) {
      meta.vendorName = base.charAt(0).toUpperCase() + base.slice(1);
    }
  }

  const docxMetaText = [topParagraphs.slice(0, 45).join('\n'), ...(tables[0] || []).flat(), meta.notes].join('\n');
  meta.edition = detectEditionFromSources(docxMetaText, parsedEntries);
  meta.wcagVersion = detectWcagVersionFromSources(docxMetaText, parsedEntries);

  const uniqueCount = new Set(parsedEntries.map((e) => e.criterionId)).size;
  const duplicates = summarizeDuplicates(parsedEntries);

  return {
    schemaVersion: 'veriacr/1.0',
    importedFrom: {
      format: 'docx',
      filename,
      parsedCriteriaCount: uniqueCount,
      rawRowCount: parsedEntries.length,
      duplicates,
    },
    meta,
    entries: parsedEntries,
  };
}

// ============================================================
// 2. OpenACR YAML Parser (Supports GSA OpenACR + VeriACR YAML)
// ============================================================
function unquoteYaml(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    if (s.startsWith('"')) {
      try {
        return JSON.parse(s);
      } catch {
        return s.slice(1, -1);
      }
    }
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

function normalizeOpenAcrConformance(raw) {
  const s = unquoteYaml(raw).trim();
  const map = {
    supports: 'Supports',
    'partially-supports': 'Partially Supports',
    'partially supports': 'Partially Supports',
    'does-not-support': 'Does Not Support',
    'does not support': 'Does Not Support',
    'not-applicable': 'Not Applicable',
    'not applicable': 'Not Applicable',
    'not-evaluated': 'Not Evaluated',
    'not evaluated': 'Not Evaluated',
  };
  return map[s.toLowerCase()] || s;
}

function worstConformance(levels) {
  const rank = {
    'Does Not Support': 5,
    'Partially Supports': 4,
    'Needs Manual Review': 3,
    'Not Evaluated': 2,
    'Supports': 1,
    'Not Applicable': 0,
  };
  let best = '';
  let bestRank = -1;
  for (const lvl of levels) {
    if (!lvl) continue;
    let r = rank[lvl];
    if (r === undefined) {
      r = /^(?:See\s+|Refer\s+to\s+|Heading\s+cell)/i.test(String(lvl).trim()) ? 0.5 : 3;
    }
    if (r > bestRank) {
      bestRank = r;
      best = lvl;
    }
  }
  return best;
}

/**
 * Deterministic OpenACR YAML parser preserving exact parsed rows & duplicates.
 */
export function parseOpenAcrYaml(yamlText, filename = 'uploaded-openacr.yaml') {
  const lines = String(yamlText || '').replace(/\r\n/g, '\n').split('\n');

  const meta = {
    productName: '',
    productVersion: '',
    reportDate: '',
    vendorName: '',
    contactEmail: '',
    productDescription: '',
    edition: '',
    scopeUrls: [],
    evaluationMethods: [],
    assistiveTechMatrix: [],
    notes: '',
  };

  let section = '';
  let currentCrit = null;
  let inRemediation = false;
  let inListField = null;
  let currentComp = null;
  let blockScalar = null; // { indent, fold, lines, onCommit }
  let saw508 = false;
  let sawEu = false;

  const parsedEntries = [];

  const flushBlockScalar = () => {
    if (!blockScalar) return;
    const joined = blockScalar.fold
      ? blockScalar.lines.join(' ').replace(/\s+/g, ' ').trim()
      : blockScalar.lines.join('\n').trim();
    blockScalar.onCommit(joined);
    blockScalar = null;
  };

  const commitComponent = () => {
    if (!currentCrit || !currentComp) return;
    if (currentComp.name && currentComp.name.toLowerCase() !== 'none' && !String(currentComp.conformance || '').trim()) {
      currentCrit.hasBlankComponent = true;
    }
    if (currentComp.conformance || currentComp.notes) {
      currentCrit.components.push(currentComp);
    }
    currentComp = null;
  };

  const commitCriterion = () => {
    flushBlockScalar();
    commitComponent();
    if (!currentCrit || !currentCrit.id) return;
    const id = currentCrit.id;
    if (/^(302|602|603)\./.test(id)) saw508 = true;
    if (/^12\./.test(id)) sawEu = true;

    let finalConformance = currentCrit.conformance || '';
    let finalRemarks = currentCrit.remarks || '';
    if (currentCrit.components.length === 1) {
      const only = currentCrit.components[0];
      if (!finalConformance && only.conformance) finalConformance = only.conformance;
      if (!finalRemarks && only.notes) finalRemarks = only.notes;
    } else if (currentCrit.components.length > 1) {
      const active = currentCrit.components.filter((c) => c.name.toLowerCase() !== 'none');
      const pool = active.length ? active : currentCrit.components;
      if (!finalConformance) {
        finalConformance = worstConformance(pool.map((c) => c.conformance));
      }
      if (!finalRemarks) {
        finalRemarks = pool
          .filter((c) => c.notes)
          .map((c) => `[${c.name}] ${c.notes}`)
          .join(' ')
          .trim();
      }
    }

    const hasBlankComp =
      Boolean(currentCrit.hasBlankComponent) ||
      (currentCrit.components.length > 0 &&
        currentCrit.components.some((c) => c.name.toLowerCase() !== 'none' && !String(c.conformance || '').trim()));
    const entry = {
      criterionId: id,
      conformance: finalConformance,
      remarks: finalRemarks,
      remediation:
        currentCrit.remediation &&
        (currentCrit.remediation.targetDate || currentCrit.remediation.ticket || currentCrit.remediation.workaround)
          ? currentCrit.remediation
          : null,
      autoEvidence: null,
      manualVerified: Boolean(finalConformance && finalConformance !== 'Needs Manual Review' && !hasBlankComp),
    };
    if (currentCrit.components.length > 1) {
      const active = currentCrit.components.filter((c) => c.name.toLowerCase() !== 'none');
      const pool = active.length ? active : currentCrit.components;
      entry.scopeRatings = pool.map((c) => ({
        scope: c.name,
        conformance: c.conformance,
        rawConformance: c.conformance,
      }));
    }
    parsedEntries.push(entry);
    currentCrit = null;
    inRemediation = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const indent = raw.search(/\S/);

    if (blockScalar) {
      if (!trimmed) {
        blockScalar.lines.push('');
        continue;
      }
      if (indent > blockScalar.indent) {
        blockScalar.lines.push(raw.slice(Math.min(indent, blockScalar.indent + 2)).trimEnd());
        continue;
      }
      flushBlockScalar();
    }

    if (!trimmed || trimmed.startsWith('#')) continue;

    if (indent === 0) {
      commitCriterion();
      inListField = null;
      const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(trimmed);
      if (!m) continue;
      const key = m[1];
      const rawVal = m[2].trim();
      const isBlock = /^[|>][+-]?$/.test(rawVal);
      const val = isBlock ? '' : unquoteYaml(rawVal);
      section = key;
      if (key === 'report_date' && val) meta.reportDate = parseDateBestEffort(val);
      if (key === 'notes') {
        if (isBlock) blockScalar = { indent: 0, fold: rawVal.startsWith('>'), lines: [], onCommit: (t) => { meta.notes = t; } };
        else if (val) meta.notes = val;
      }
      if (key === 'edition' && val) meta.edition = val.toUpperCase();
      if (key === 'evaluation_methods_used') {
        if (val) meta.evaluationMethods.push(val);
        else inListField = 'evaluationMethods';
      }
      if (key === 'assistive_tech_matrix') {
        inListField = 'assistiveTechMatrix';
      }
      if (key === 'title' && val && !meta.productName) {
        meta.productName = val.replace(/Accessibility Conformance Report/i, '').trim();
      }
      continue;
    }

    if (inListField && trimmed.startsWith('- ')) {
      const item = unquoteYaml(trimmed.slice(2));
      if (item) meta[inListField].push(item);
      continue;
    }

    if (section === 'product' || section === 'vendor' || section === 'author') {
      const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(trimmed);
      if (!m) continue;
      const k = m[1];
      const rawVal = m[2].trim();
      const isBlock = /^[|>][+-]?$/.test(rawVal);
      const v = isBlock ? '' : unquoteYaml(rawVal);
      if (section === 'product') {
        if (k === 'name' && v) meta.productName = v;
        if (k === 'version' && v) meta.productVersion = v;
        if (k === 'description') {
          if (isBlock) blockScalar = { indent, fold: rawVal.startsWith('>'), lines: [], onCommit: (t) => { meta.productDescription = t; } };
          else if (v) meta.productDescription = v;
        }
      } else {
        if ((k === 'name' || k === 'company_name') && v) meta.vendorName = v;
        if ((k === 'contact_email' || k === 'email') && v) meta.contactEmail = v;
      }
      continue;
    }

    if (section === 'chapters') {
      const numMatch = /^-\s*num\s*:\s*(.+)$/.exec(trimmed);
      if (numMatch) {
        commitCriterion();
        currentCrit = {
          id: unquoteYaml(numMatch[1]),
          conformance: '',
          remarks: '',
          components: [],
          remediation: { targetDate: '', ticket: '', workaround: '' },
        };
        continue;
      }
      if (!currentCrit) continue;

      if (/^components\s*:$/.test(trimmed)) {
        commitComponent();
        continue;
      }

      if (/^remediation\s*:$/.test(trimmed)) {
        inRemediation = true;
        continue;
      }

      const compNameMatch = /^-\s*name\s*:\s*(.+)$/.exec(trimmed);
      if (compNameMatch) {
        commitComponent();
        currentComp = { name: unquoteYaml(compNameMatch[1]) || 'component', conformance: '', notes: '' };
        continue;
      }

      const kv = /^(?:-\s*)?([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(trimmed);
      if (!kv) continue;
      const k = kv[1];
      const rawVal = kv[2].trim();
      const isBlock = /^[|>][+-]?$/.test(rawVal);
      const v = isBlock ? '' : unquoteYaml(rawVal);

      if (inRemediation && indent >= 10) {
        if (k === 'target_date') currentCrit.remediation.targetDate = v;
        if (k === 'ticket') currentCrit.remediation.ticket = v;
        if (k === 'workaround') currentCrit.remediation.workaround = v;
        continue;
      } else if (inRemediation && indent < 10) {
        inRemediation = false;
      }

      if (currentComp) {
        if ((k === 'level' || k === 'conformance') && v && !/^(A|AA|AAA|WCAG|Revised|EN)/i.test(v)) {
          currentComp.conformance = normalizeOpenAcrConformance(v);
        } else if (k === 'notes' || k === 'remarks') {
          if (isBlock) {
            const targetComp = currentComp;
            blockScalar = {
              indent,
              fold: rawVal.startsWith('>'),
              lines: [],
              onCommit: (t) => {
                targetComp.notes = targetComp.notes ? `${targetComp.notes} ${t}` : t;
              },
            };
          } else if (v) {
            currentComp.notes = currentComp.notes ? `${currentComp.notes} ${v}` : v;
          }
        }
        continue;
      }

      if (k === 'conformance' && v) {
        currentCrit.conformance = normalizeOpenAcrConformance(v);
      } else if (k === 'level' && v && !/^(A|AA|AAA|WCAG|Revised|EN)/i.test(v)) {
        currentCrit.conformance = normalizeOpenAcrConformance(v);
      } else if (k === 'remarks' || k === 'notes') {
        if (isBlock) {
          const targetCrit = currentCrit;
          blockScalar = {
            indent,
            fold: rawVal.startsWith('>'),
            lines: [],
            onCommit: (t) => {
              targetCrit.remarks = targetCrit.remarks ? `${targetCrit.remarks} ${t}` : t;
            },
          };
        } else if (v) {
          currentCrit.remarks = currentCrit.remarks ? `${currentCrit.remarks} ${v}` : v;
        }
      }
    }
  }
  commitCriterion();

  if (!meta.edition) {
    if (saw508 && sawEu) meta.edition = 'INT';
    else if (saw508) meta.edition = '508';
    else if (sawEu) meta.edition = 'EU';
    else meta.edition = 'WCAG';
  }
  if (!meta.wcagVersion) {
    meta.wcagVersion = detectWcagVersionFromSources(yamlText.slice(0, 1200), parsedEntries);
  }

  const uniqueCount = new Set(parsedEntries.filter((e) => ALL_CRITERIA_MAP.has(e.criterionId)).map((e) => e.criterionId)).size;
  const duplicates = summarizeDuplicates(parsedEntries);

  return {
    schemaVersion: 'veriacr/1.0',
    importedFrom: {
      format: 'openacr-yaml',
      filename,
      parsedCriteriaCount: uniqueCount,
      rawRowCount: parsedEntries.length,
      duplicates,
    },
    meta,
    entries: parsedEntries,
  };
}

// ============================================================
// 3. Browser-Local & CLI PDF VPAT Parser (Powered by Vendored Mozilla PDF.js)
//    Handles standard /ToUnicode CMaps, CIDFonts, compressed streams,
//    and self-calibrating (x, y) 3-column table reconstruction offline.
// ============================================================
let _cachedPdfJsLib = null;

async function loadPdfJsLib() {
  if (_cachedPdfJsLib) return _cachedPdfJsLib;
  const pdfJsUrl = new URL('../vendor/pdfjs/pdf.min.mjs', import.meta.url).href;
  const pdfWorkerUrl = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const lib = await import(pdfJsUrl);
  if (lib.GlobalWorkerOptions) {
    lib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
  _cachedPdfJsLib = lib;
  return lib;
}

function joinPdfLineItems(items) {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let out = '';
  let prevEnd = null;
  for (const it of sorted) {
    const t = it.str;
    if (!t) continue;
    if (prevEnd !== null) {
      const gap = it.x - prevEnd;
      if (gap > Math.max(1.5, (it.h || 10) * 0.14) && !out.endsWith(' ') && !t.startsWith(' ')) {
        out += ' ';
      }
    }
    out += t;
    prevEnd = it.x + (it.w || 0);
  }
  return out.replace(/[ \t]+/g, ' ').trim();
}

function normalizePdfConformanceCell(raw) {
  return parseConformanceCell(raw, { preserveNA: true });
}

function multCtm(ctm, m) {
  return [
    m[0] * ctm[0] + m[1] * ctm[2],
    m[0] * ctm[1] + m[1] * ctm[3],
    m[2] * ctm[0] + m[3] * ctm[2],
    m[2] * ctm[1] + m[3] * ctm[3],
    m[4] * ctm[0] + m[5] * ctm[2] + ctm[4],
    m[4] * ctm[1] + m[5] * ctm[3] + ctm[5],
  ];
}

function applyCtm(ctm, x, y) {
  return [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
}

async function extractPdfGridLines(page, pdfjsLib, pageWidth, pageHeight) {
  const OPS = pdfjsLib.OPS || {};
  let opList;
  try {
    opList = await page.getOperatorList();
  } catch {
    return { wideH: [], vEdges: [] };
  }
  const hSegs = [];
  const vSegs = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];

  const pushRect = (x, y, w, h) => {
    const [x1, y1] = applyCtm(ctm, x, y);
    const [x2, y2] = applyCtm(ctm, x + w, y + h);
    const xMin = Math.min(x1, x2);
    const xMax = Math.max(x1, x2);
    const yMin = Math.min(y1, y2);
    const yMax = Math.max(y1, y2);
    const bw = xMax - xMin;
    const bh = yMax - yMin;
    if (bw >= pageWidth * 0.96 && bh >= pageHeight * 0.96) return;
    if (bh <= 3.5 && bw >= 20) {
      hSegs.push({ y: (yMin + yMax) / 2, xMin, xMax });
    } else if (bw <= 3.5 && bh >= 8) {
      vSegs.push({ x: (xMin + xMax) / 2, yMin, yMax });
    } else if (bw >= 20 && bh >= 8) {
      hSegs.push({ y: yMax, xMin, xMax });
      hSegs.push({ y: yMin, xMin, xMax });
      vSegs.push({ x: xMin, yMin, yMax });
      vSegs.push({ x: xMax, yMin, yMax });
    }
  };

  const pushSeg = (ux1, uy1, ux2, uy2) => {
    const [x1, y1] = applyCtm(ctm, ux1, uy1);
    const [x2, y2] = applyCtm(ctm, ux2, uy2);
    if (Math.abs(y1 - y2) <= 2.0 && Math.abs(x1 - x2) >= 20) {
      hSegs.push({ y: (y1 + y2) / 2, xMin: Math.min(x1, x2), xMax: Math.max(x1, x2) });
    } else if (Math.abs(x1 - x2) <= 2.0 && Math.abs(y1 - y2) >= 8) {
      vSegs.push({ x: (x1 + x2) / 2, yMin: Math.min(y1, y2), yMax: Math.max(y1, y2) });
    }
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];
    if (fn === OPS.save) {
      stack.push([...ctm]);
    } else if (fn === OPS.restore) {
      if (stack.length > 0) ctm = stack.pop();
    } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
      ctm = multCtm(ctm, args);
    } else if (fn === OPS.rectangle && Array.isArray(args) && args.length >= 4) {
      pushRect(args[0], args[1], args[2], args[3]);
    } else if (fn === OPS.constructPath && Array.isArray(args)) {
      const subOps = args[0] || [];
      const coords = args[1] || [];
      let k = 0;
      let curX = 0;
      let curY = 0;
      let subX = 0;
      let subY = 0;
      for (const sop of subOps) {
        if (sop === OPS.moveTo) {
          curX = subX = coords[k++];
          curY = subY = coords[k++];
        } else if (sop === OPS.lineTo) {
          const nx = coords[k++];
          const ny = coords[k++];
          pushSeg(curX, curY, nx, ny);
          curX = nx;
          curY = ny;
        } else if (sop === OPS.curveTo) {
          curX = coords[k + 4];
          curY = coords[k + 5];
          k += 6;
        } else if (sop === OPS.curveTo2 || sop === OPS.curveTo3) {
          curX = coords[k + 2];
          curY = coords[k + 3];
          k += 4;
        } else if (sop === OPS.closePath) {
          pushSeg(curX, curY, subX, subY);
          curX = subX;
          curY = subY;
        } else if (sop === OPS.rectangle) {
          pushRect(coords[k++], coords[k++], coords[k++], coords[k++]);
        }
      }
    }
  }

  const wideMinSpan = Math.max(240, pageWidth * 0.45);
  const hByY = [];
  for (const s of [...hSegs].sort((a, b) => b.y - a.y || a.xMin - b.xMin)) {
    const grp = hByY.find((g) => Math.abs(g.y - s.y) <= 2.5);
    if (grp) {
      grp.segs.push(s);
    } else {
      hByY.push({ y: s.y, segs: [s] });
    }
  }

  const wideH = [];
  for (const grp of hByY) {
    const sorted = grp.segs.sort((a, b) => a.xMin - b.xMin);
    let maxMergedSpan = 0;
    let curMin = sorted[0].xMin;
    let curMax = sorted[0].xMax;
    for (let j = 1; j < sorted.length; j++) {
      if (sorted[j].xMin <= curMax + 10) {
        curMax = Math.max(curMax, sorted[j].xMax);
      } else {
        maxMergedSpan = Math.max(maxMergedSpan, curMax - curMin);
        curMin = sorted[j].xMin;
        curMax = sorted[j].xMax;
      }
    }
    maxMergedSpan = Math.max(maxMergedSpan, curMax - curMin);
    if (maxMergedSpan >= wideMinSpan) {
      const prev = wideH[wideH.length - 1];
      if (prev === undefined || Math.abs(prev - grp.y) > 3.0) {
        wideH.push(grp.y);
      }
    }
  }

  const vClusters = [];
  for (const s of vSegs.sort((a, b) => a.x - b.x)) {
    const last = vClusters[vClusters.length - 1];
    if (last && Math.abs(last.x - s.x) <= 2.5) {
      last.span += Math.max(0, s.yMax - s.yMin);
      last.x = (last.x * last.count + s.x) / (last.count + 1);
      last.count++;
    } else {
      vClusters.push({ x: s.x, span: Math.max(0, s.yMax - s.yMin), count: 1 });
    }
  }
  const vEdges = vClusters.filter((c) => c.span >= 32).map((c) => c.x);

  return { wideH, vEdges };
}

/**
 * Parse a real PDF VPAT / ACR file locally without uploading bytes,
 * using vendored Mozilla PDF.js for /ToUnicode CMap decoding, vector table grid borders,
 * and per-page (x, y) column calibration offline.
 */
export async function parsePdfVpat(bufferOrBytes, filename = 'uploaded-vpat.pdf') {
  const bytes = bufferOrBytes instanceof Uint8Array ? bufferOrBytes : new Uint8Array(bufferOrBytes);
  const latin1 = new TextDecoder('latin1');
  if (bytes.length < 16 || !latin1.decode(bytes.subarray(0, 8)).startsWith('%PDF-')) {
    throw new Error('Not a valid PDF file (%PDF- header missing).');
  }

  let pdfDoc;
  try {
    const pdfjsLib = await loadPdfJsLib();
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(bytes),
      verbosity: 0,
      disableFontFace: true,
      useSystemFonts: true,
    });
    pdfDoc = await loadingTask.promise;

    const pagesData = [];
    const pageLines = [];
    for (let p = 1; p <= pdfDoc.numPages; p++) {
      const page = await pdfDoc.getPage(p);
      const view = Array.isArray(page.view) && page.view.length >= 4 ? page.view : [0, 0, 612, 792];
      const pageWidth = Math.abs(view[2] - view[0]) || 612;
      const pageHeight = Math.abs(view[3] - view[1]) || 792;
      const [tc, grid] = await Promise.all([
        page.getTextContent(),
        extractPdfGridLines(page, pdfjsLib, pageWidth, pageHeight),
      ]);
      const rawItems = [];
      for (const it of tc.items) {
        const cleanStr = String(it.str || '').replace(/\u0000/g, '');
        if (!cleanStr.trim()) continue;
        const x = it.transform[4];
        const y = it.transform[5];
        const h = Math.abs(it.transform[3]) || Math.abs(it.height) || 10;
        const w = it.width || 0;
        rawItems.push({ str: cleanStr, x, y, w, h });
      }
      rawItems.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const it of rawItems) {
        const last = lines[lines.length - 1];
        if (last && Math.abs(last.y - it.y) <= Math.max(3.5, it.h * 0.45)) {
          last.items.push(it);
        } else {
          lines.push({ page: p, y: it.y, items: [it] });
        }
      }
      for (const ln of lines) {
        ln.text = joinPdfLineItems(ln.items);
        pageLines.push(ln);
      }
      pagesData.push({ page: p, width: pageWidth, height: pageHeight, lines, grid });
    }

    return finalizeParsedPdf({ pagesData, pageLines, filename });
  } catch (err) {
    if (String(err?.message || '').startsWith('Could not extract structured')) {
      throw err;
    }
    throw new Error(
      `Could not open PDF via PDF.js (${err?.message || 'corrupt or encrypted PDF'}). Upload the source Word .docx or OpenACR .yaml for exact auditing.`
    );
  }
}

function finalizeParsedPdf({ pagesData, pageLines, filename }) {

  const isRunningChrome = (t) =>
    /^Page\s+\d+\s+of\s+\d+$/i.test(t) ||
    /^\d{1,3}$/.test(t) ||
    /^_{5,}$/.test(t) ||
    /^["“]?Voluntary Product Accessibility Template/i.test(t) ||
    /registered service marks of/i.test(t) ||
    /service marks of the Information Technology/i.test(t) ||
    /Level Access\s*\|\s*Client/i.test(t);

  const dynamicChromeSigs = new Set();
  if (pagesData.length >= 4) {
    const chromeCounts = new Map();
    const minRepeat = Math.max(3, Math.floor(pagesData.length * 0.25));
    for (const pd of pagesData) {
      const h = pd.height || 792;
      const topFloor = h - Math.max(70, Math.round(h * 0.11));
      const botCeil = Math.max(105, Math.round(h * 0.175));
      const seenOnPage = new Set();
      for (const ln of pd.lines) {
        if (!ln.text || (ln.y < topFloor && ln.y > botCeil)) continue;
        if (/^(?:Criteria|Checkpoint|Success\s+Criterion)\b/i.test(ln.text)) continue;
        if (/^(?:Supports|Partially|Does\s+Not|Not\b|Applicable|Evaluated|With\s+Exceptions?|See\s+WCAG|Web\s*:|Software\s*:|Closed\s*:|Authoring\s+Tool\s*:|Electronic\s+Docs\s*:)/i.test(ln.text.trim())) continue;
        if (extractCriterionId(ln.text)) continue;
        const sig = ln.text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
        if (sig.length >= 25 && !seenOnPage.has(sig)) {
          seenOnPage.add(sig);
          chromeCounts.set(sig, (chromeCounts.get(sig) || 0) + 1);
        }
      }
    }
    for (const [sig, cnt] of chromeCounts) {
      if (cnt >= minRepeat) dynamicChromeSigs.add(sig);
    }
  }
  const isChromeLine = (ln, pageHeight = 792) => {
    if (!ln || !ln.text) return true;
    if (isRunningChrome(ln.text)) return true;
    if (dynamicChromeSigs.size > 0) {
      const h = pageHeight || 792;
      const topFloor = h - Math.max(70, Math.round(h * 0.11));
      const botCeil = Math.max(105, Math.round(h * 0.175));
      if (ln.y >= topFloor || ln.y <= botCeil) {
        const sig = ln.text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
        if (dynamicChromeSigs.has(sig)) return true;
      }
    }
    return false;
  };

  const isTableHeaderAt = (linesArr, idx) => {
    const ln = linesArr[idx];
    if (!ln) return false;
    const nextLn = linesArr[idx + 1];
    const hasStandaloneCriteria = ln.items.some((it) =>
      /^(?:Criteria|Checkpoint|Success\s+Criterion)\b/i.test(it.str.trim())
    );
    const hasJoinedHeaderCol = /^(?:WCAG\s+2\.\s*\d\s+(?:Checkpoint|Success\s+Criterion)|Criteria|Checkpoint)\b/i.test(
      ln.text.trim()
    );
    const hasTwoLineCheckpoint =
      /^WCAG\s+2\.\s*\d\b/i.test(ln.text.trim()) &&
      Boolean(nextLn && /\bCheckpoint\b/i.test(nextLn.text));
    if (!hasStandaloneCriteria && !hasJoinedHeaderCol && !hasTwoLineCheckpoint) return false;
    const win = linesArr.slice(Math.max(0, idx - 1), idx + 3).map((l) => l.text).join(' ');
    if (/\b(?:Level|WCAG\s+Level)\b/i.test(win) && /\bEvaluation\b/i.test(win) && !/\b(?:Remarks|Explanations?)\b/i.test(win)) {
      return false;
    }
    return /\b(Conformance|Evaluation|Remarks|Explanations?)\b/i.test(win);
  };

  let firstTableIdx = -1;
  for (let i = 0; i < pageLines.length; i++) {
    if (isTableHeaderAt(pageLines, i)) {
      firstTableIdx = i;
      break;
    }
  }
  if (firstTableIdx === -1) firstTableIdx = Math.min(pageLines.length, 80);

  const firstTablePage = pageLines[firstTableIdx]?.page || pagesData[0]?.page || 1;
  const isInstructionPageText = (txt) =>
    /\b(?:Table\s+Information\s+for\s+VPAT|This\s+section\s+provides\s+guidance|Essential\s+Requirements\s+and\s+Best\s+Practices|About\s+This\s+Document|How\s+to\s+Use\s+This\s+Template|Best\s+Practices\s+for\s+Authors|Report\s+Size:\s+To\s+reduce)\b/i.test(
      txt
    ) && !/\bName\s+of\s+Product(?:\s*[/&]\s*Version)?\s*[:|]/i.test(txt);

  let lastGuidancePage = 0;
  const skippedGuidancePages = new Set();
  for (const pd of pagesData) {
    if (pd.page > firstTablePage) break;
    const pageTxt = pd.lines.map((l) => l.text).join('\n');
    if (isInstructionPageText(pageTxt)) {
      skippedGuidancePages.add(pd.page);
      lastGuidancePage = Math.max(lastGuidancePage, pd.page);
    }
  }
  for (const pd of pagesData) {
    if (pd.page < lastGuidancePage) {
      const pageTxt = pd.lines.map((l) => l.text).join('\n');
      if (!/\bName\s+of\s+Product(?:\s*[/&]\s*Version)?\s*[:|]/i.test(pageTxt)) {
        skippedGuidancePages.add(pd.page);
      }
    }
  }

  const headerLines = pageLines
    .slice(0, firstTableIdx)
    .filter((l) => l.text && !isRunningChrome(l.text) && !skippedGuidancePages.has(l.page))
    .map((l) => l.text);
  const headerJoined = headerLines.join('\n');

  const sectionLabels = [
    { key: 'productNameRaw', rx: /^Name\s+of\s+Product(?:\s*[/&]\s*Version)?\s*[:|-]?\s*(.*)$/i },
    { key: 'reportDateRaw', rx: /^Report\s+Date\s*[:|-]?\s*(.*)$/i },
    { key: 'productDescription', rx: /^Product\s+Description\s*[:|-]?\s*(.*)$/i },
    { key: 'vendorName', rx: /^(?:Vendor|Organization|Company)(?:\s*Name)?\s*[:|]\s*(.*)$/i },
    { key: 'contactRaw', rx: /^Contact\s+Information\s*[:|-]?\s*(.*)$/i },
    { key: 'notes', rx: /^Notes\s*[:|-]?\s*(.*)$/i },
    { key: 'evalMethods', rx: /^Evaluation\s+Methods\s+Used\s*[:|-]?\s*(.*)$/i },
    { key: '_stop', rx: /^(?:Applicable\s+Standards\/Guidelines|Applicable\s+Standards$|Terms$|WCAG\s+2\.x\s+Report|Table\s+\d|Update\s+Date)/i },
  ];

  const blocks = {};
  let activeKey = null;
  for (const line of headerLines) {
    let matched = false;
    for (const s of sectionLabels) {
      const m = s.rx.exec(line);
      if (m) {
        activeKey = s.key === '_stop' ? null : s.key;
        if (activeKey) {
          blocks[activeKey] = (blocks[activeKey] ? blocks[activeKey] + ' ' : '') + (m[1] || '').trim();
        }
        matched = true;
        break;
      }
    }
    if (!matched && activeKey) {
      blocks[activeKey] = (blocks[activeKey] ? blocks[activeKey] + ' ' : '') + line;
    }
  }

  const wcagVersion = detectWcagVersionFromSources(headerJoined, []);

  const meta = {
    productName: '',
    productVersion: '',
    reportDate: parseDateBestEffort(blocks.reportDateRaw || ''),
    vendorName: (blocks.vendorName || '').trim(),
    contactEmail: '',
    productDescription: (blocks.productDescription || '').trim(),
    edition: 'WCAG',
    wcagVersion,
    scopeUrls: [],
    evaluationMethods: (blocks.evalMethods || '').trim() ? [(blocks.evalMethods || '').trim()] : [],
    assistiveTechMatrix: [],
    notes: (blocks.notes || '').trim(),
  };

  if (blocks.productNameRaw) {
    const val = blocks.productNameRaw.trim();
    const vm = /\bv?(?:Version\s*)?(\d+\.\d+(?:\.\d+)?)\b/i.exec(val);
    meta.productName = vm ? val.replace(vm[0], '').replace(/[|,:;\s]+$/, '').trim() : val;
    if (vm) meta.productVersion = vm[1];
  }
  const em = /[^\s@,;()]+@[^\s@,;()]+\.[^\s@,;()]+/.exec(blocks.contactRaw || headerJoined);
  if (em) meta.contactEmail = em[0];
  if (!meta.vendorName && headerLines.length > 0) {
    const titleLine = headerLines.find((l) => /Accessibility\s+Conformance\s+Report/i.test(l));
    if (titleLine) {
      const candidateVendor = titleLine.replace(/Accessibility\s+Conformance\s+Report.*$/i, '').trim();
      if (candidateVendor && !/^\[?\s*(?:Company|Vendor|Organization)(?:\s+Name)?\s*\]?$/i.test(candidateVendor)) {
        meta.vendorName = candidateVendor;
      }
    }
  }
  if (!meta.vendorName && meta.contactEmail) {
    const dom = meta.contactEmail.split('@')[1] || '';
    const base = dom.split('.')[0] || '';
    if (base && !['gmail', 'outlook', 'yahoo', 'hotmail', 'icloud'].includes(base.toLowerCase())) {
      meta.vendorName = base.charAt(0).toUpperCase() + base.slice(1);
    }
  }
  if (!meta.productName && headerLines[0]) {
    const fallbackProd = headerLines[0].replace(/Accessibility Conformance Report/i, '').trim();
    meta.productName = /^\[?\s*Company\s*\]?$/i.test(fallbackProd) ? filename.replace(/\.pdf$/i, '') : (fallbackProd || filename.replace(/\.pdf$/i, ''));
  }

  const statusExactRe =
    /^(?:(?:Web|Software|Desktop(?:\s+App(?:lication)?)?|Mobile(?:\s+App(?:lication)?)?|Closed(?:\s+Functionality(?:\s+Products?|\s+Software)?)?|Open\s+Functionality(?:\s+Software)?|Authoring\s+Tools?|Electronic\s+Doc(?:ument)?s?)\s*:\s*)?(?:Supports(?:\s+with\s+exceptions?)?|Partially\s*Support(?:s|ed)?|Does\s*Not\s*Support(?:ed)?|Not\s*Applicable|Not\s*Evaluated|Partially|Does\s*Not)$/i;
  const calibrateBoundsForLines = (linesArr, vEdges = [], prevBounds = null) => {
    const confHeaderStarts = [];
    const confHeaderEnds = [];
    const remHeaderStarts = [];

    for (let idx = 0; idx < linesArr.length; idx++) {
      const ln = linesArr[idx];
      if (isTableHeaderAt(linesArr, idx)) {
        for (const l2 of linesArr.slice(idx, idx + 2)) {
          for (const it of l2.items) {
            const s = it.str.trim();
            if (/^(?:Conformance|Evaluation)\b/i.test(s)) {
              confHeaderStarts.push(it.x);
              confHeaderEnds.push(it.x + it.w);
            }
            if (/^(?:Remarks|Explanations?)\b/i.test(s)) {
              remHeaderStarts.push(it.x);
            }
          }
        }
      }
    }

    const remHeaderFloor = remHeaderStarts.length ? Math.min(...remHeaderStarts) - 6 : 510;
    const confAnchorX = confHeaderStarts.length ? Math.min(...confHeaderStarts) : null;
    const rawStatusItems = [];
    for (let idx = 0; idx < linesArr.length; idx++) {
      if (isTableHeaderAt(linesArr, idx)) continue;
      const ln = linesArr[idx];
      for (const it of ln.items) {
        const s = it.str.trim();
        if (it.x >= 120 && it.x < remHeaderFloor && s.length <= 45 && statusExactRe.test(s)) {
          rawStatusItems.push({ x: it.x, end: it.x + it.w });
        }
      }
    }

    const leftClusterLimit =
      rawStatusItems.length > 0 ? Math.min(...rawStatusItems.map((s) => s.x)) + 45 : Infinity;
    const statusItems = rawStatusItems.filter(
      (s) => s.x <= leftClusterLimit && (confAnchorX === null || s.x < confAnchorX + 95)
    );
    const statusStarts = statusItems.map((s) => s.x);
    const statusEnds = statusItems.map((s) => s.end);

    if (vEdges.length >= 2) {
      const rightmostEdge = Math.max(...vEdges);
      const minLeftStatus = statusStarts.length ? Math.min(...statusStarts) : Infinity;
      const targetConfMax =
        confAnchorX !== null
          ? Math.min(confAnchorX, minLeftStatus) + 4
          : Number.isFinite(minLeftStatus)
            ? minLeftStatus + 4
            : (prevBounds ? prevBounds.confX + 18 : 240);
      const confCandidates = vEdges.filter((v) => v >= 110 && v <= targetConfMax);
      if (confCandidates.length > 0) {
        const vConf = confCandidates[confCandidates.length - 1];
        const minRemBoundary = Math.max(
          vConf + 45,
          confHeaderEnds.length ? Math.max(...confHeaderEnds) - 8 : 0
        );
        const remMax = Math.min(
          rightmostEdge - 80,
          remHeaderStarts.length ? Math.min(...remHeaderStarts) + 8 : rightmostEdge - 80
        );
        const remCandidates = vEdges.filter((v) => v >= minRemBoundary && v <= remMax);
        if (remCandidates.length > 0) {
          const snappedConfX =
            Number.isFinite(minLeftStatus) && minLeftStatus >= vConf - 6 && minLeftStatus < vConf
              ? minLeftStatus - 2
              : vConf - 1.5;
          return {
            confX: snappedConfX,
            remX: remCandidates[0] - 4.0,
            usedVectorCols: true,
          };
        }
      }
    }

    const hasLocalSignals = confHeaderStarts.length > 0 || statusStarts.length > 0;
    if (!hasLocalSignals && vEdges.length < 3 && prevBounds) {
      return prevBounds;
    }

    let confX = statusStarts.length
      ? Math.min(...statusStarts) - 6
      : confHeaderStarts.length
        ? Math.min(...confHeaderStarts) - 10
        : prevBounds?.confX ?? 210;
    if (confHeaderStarts.length && !statusStarts.length) {
      confX = Math.min(confX, Math.min(...confHeaderStarts) - 8);
    }

    const col1RightEdge = Math.max(
      confHeaderEnds.length ? Math.max(...confHeaderEnds) : 0,
      statusEnds.length ? Math.max(...statusEnds) : 0
    );
    const remHeaderMin = remHeaderStarts.length ? Math.min(...remHeaderStarts) - 8 : 0;
    let remX =
      col1RightEdge > confX + 40
        ? remHeaderMin > col1RightEdge + 6
          ? Math.min(col1RightEdge + 8, remHeaderMin)
          : col1RightEdge + 8
        : remHeaderMin > confX + 45
          ? remHeaderMin
          : prevBounds?.remX ?? confX + 115;

    return { confX, remX, usedVectorCols: false };
  };

  const docFallbackBounds = calibrateBoundsForLines(pageLines.slice(firstTableIdx));
  let activeBounds = docFallbackBounds;
  let inTable = false;
  let currentRow = null;
  let pendingRem = [];
  const parsedEntries = [];
  let saw508 = false;
  let sawEu = false;

  const CROSS_REF_START_RX =
    /^(?:Related\s+WCAG|Also\s+applies\s+to|See\s+also|Mapped\s+to|Revised\s+Section\s+508(?:\s+Criteria)?|EN\s*301\s*549(?:\s+Criteria)?)\b/i;
  const CROSS_REF_ONLY_LINE_RX =
    /^(?:\d{1,3}(?:\.\d{1,2}){0,5})\s*\((?:Web|Software|Electronic|Authoring|Support|Product|Non-web|Open|Closed)[^)]*\)$/i;
  const SECTION_DIVIDER_RX =
    /^(?:Table\s+\d+\s*:|Chapter\s+\d+\s*:|Legal\s+Disclaimer|Notes\s*:|WCAG\s+2\.x\s+Report|Revised\s+Section\s+508\s+Report|EN\s+301\s+549\s+Report)/i;

  const flushRow = () => {
    if (!currentRow) return;
    let confRaw = currentRow.confParts.join('\n').replace(/[ \t]+/g, ' ').trim();
    let remRaw = currentRow.remParts.join(' ').replace(/\s+/g, ' ').trim();

    if (!confRaw && remRaw && !currentRow.usedVectorCols) {
      const statusLead = /^(Partially\s*Supports|Does\s*Not\s*Support|Not\s*Applicable|Not\s*Evaluated|Supports)\b(.*)$/i;
      const rm = statusLead.exec(remRaw);
      if (rm) {
        confRaw = rm[1];
        remRaw = rm[2].trim();
      }
    }

    const parsedConf = normalizePdfConformanceCell(confRaw);
    const entry = {
      criterionId: currentRow.criterionId,
      conformance: parsedConf.conformance,
      remarks: remRaw,
      remediation: parseRemediationInline(remRaw),
      autoEvidence: null,
      manualVerified: false,
      verificationState: 'pdf_heuristic',
    };
    if (parsedConf.scopeRatings.length > 0) entry.scopeRatings = parsedConf.scopeRatings;
    if (parsedConf.rawConformance && parsedConf.rawConformance !== parsedConf.conformance) {
      entry.rawConformance = parsedConf.rawConformance;
    }
    parsedEntries.push(entry);
    currentRow = null;
  };

  const allCritStartXs = pageLines
    .slice(firstTableIdx)
    .map((l) => {
      const leftItems = l.items.filter((it) => it.x < 160);
      if (leftItems.length === 0) return null;
      const joined = joinPdfLineItems(leftItems);
      if (/^[\u2022\u25CF\u25E6\-*]\s/.test(joined)) return null;
      return extractCriterionId(joined) ? Math.min(...leftItems.map((it) => it.x)) : null;
    })
    .filter((x) => x !== null);
  const docBaseCol0X = allCritStartXs.length ? Math.min(...allCritStartXs) : 36;

  const inspectCol0LinesForId = (col0LineObjs, inCrossRef = false) => {
    for (const { text, startX } of col0LineObjs) {
      if (!text) continue;
      if (CROSS_REF_START_RX.test(text)) break;
      if (/^[\u2022\u25CF\u25E6\-*]\s/.test(text)) continue;
      if (startX > docBaseCol0X + 14) continue;
      if (inCrossRef && CROSS_REF_ONLY_LINE_RX.test(text)) continue;
      const cid = extractCriterionId(text, { allowOutOfSubset: true });
      if (cid) return { cid, outOfCatalog: false };
      const anyId = extractAnyStandardId(text);
      if (anyId) return { cid: null, outOfCatalog: true };
    }
    return { cid: null, outOfCatalog: false };
  };

  let gridInCrossRefBlock = false;
  for (const pd of pagesData) {
    if (pd.page < firstTablePage || skippedGuidancePages.has(pd.page)) continue;

    let lines = pd.lines;
    if (pd.page === firstTablePage) {
      const idxOnPage = lines.findIndex((_, i) => isTableHeaderAt(lines, i));
      if (idxOnPage >= 0) lines = lines.slice(idxOnPage);
    }
    if (lines.length === 0) continue;

    const firstMidHdrIdx = lines.findIndex((ln, i) => i > 2 && isTableHeaderAt(lines, i));
    const upperSegLines = firstMidHdrIdx > 0 ? lines.slice(0, firstMidHdrIdx) : lines;
    activeBounds = calibrateBoundsForLines(upperSegLines, pd.grid.vEdges, activeBounds);
    let { confX, remX, usedVectorCols } = activeBounds;
    const wideH = pd.grid.wideH || [];

    const processLinesFallback = (chunkLines) => {
      let inCrossRefBlock = gridInCrossRefBlock;
      for (let idx = 0; idx < chunkLines.length; idx++) {
        const ln = chunkLines[idx];
        const t = ln.text;
        if (!t || isChromeLine(ln, pd.height)) continue;

        if (isTableHeaderAt(chunkLines, idx)) {
          pendingRem = [];
          inTable = true;
          const nextHdrIdx = chunkLines.findIndex((l2, j) => j > idx + 1 && isTableHeaderAt(chunkLines, j));
          const segSlice = chunkLines.slice(idx, nextHdrIdx > idx ? nextHdrIdx : chunkLines.length);
          activeBounds = calibrateBoundsForLines(segSlice, pd.grid.vEdges, activeBounds);
          ({ confX, remX, usedVectorCols } = activeBounds);
          const nextT = chunkLines[idx + 1]?.text || '';
          if (/\b(Level|Explanations)\b/i.test(nextT) && !extractCriterionId(nextT) && !/\bCriteria\b/i.test(nextT)) {
            idx++;
          }
          continue;
        }

        if (SECTION_DIVIDER_RX.test(t)) {
          flushRow();
          pendingRem = [];
          inCrossRefBlock = false;
          gridInCrossRefBlock = false;
          if (/^Legal\s+Disclaimer/i.test(t)) inTable = false;
          continue;
        }

        if (!inTable) continue;

        const col0Items = ln.items.filter((it) => it.x < confX);
        const col0 = joinPdfLineItems(col0Items);
        const col1 = joinPdfLineItems(ln.items.filter((it) => it.x >= confX && it.x < remX));
        const col2 = joinPdfLineItems(ln.items.filter((it) => it.x >= remX));

        const col0StartX = col0Items.length ? Math.min(...col0Items.map((it) => it.x)) : Infinity;
        const isBulletedOrIndented = /^[\u2022\u25CF\u25E6\-*]\s/.test(col0) || col0StartX > docBaseCol0X + 14;
        const isSectionSubheaderRow =
          HEADING_PLACEHOLDER_PATTERN.test(col1) ||
          (/^\d{1,3}\s+[A-Z]/.test(col0) && !extractCriterionId(col0));

        if (isSectionSubheaderRow) {
          flushRow();
          pendingRem = [];
          inCrossRefBlock = false;
          gridInCrossRefBlock = false;
          continue;
        }

        if (CROSS_REF_START_RX.test(col0)) {
          inCrossRefBlock = true;
          gridInCrossRefBlock = true;
        }
        const isCrossRefOnlyCont = inCrossRefBlock && CROSS_REF_ONLY_LINE_RX.test(col0);
        const allowIdCheck = !isBulletedOrIndented && !isCrossRefOnlyCont;
        const cid = allowIdCheck ? extractCriterionId(col0, { allowOutOfSubset: true }) : null;
        const anyStdId = allowIdCheck ? extractAnyStandardId(col0) : null;
        if (cid) {
          inCrossRefBlock = false;
          gridInCrossRefBlock = false;
          flushRow();
          if (/^(302|602|603)\./.test(cid)) saw508 = true;
          if (/^12\./.test(cid)) sawEu = true;
          currentRow = {
            criterionId: cid,
            usedVectorCols,
            confParts: col1 ? [col1] : [],
            remParts: [...pendingRem, ...(col2 ? [col2] : [])],
          };
          pendingRem = [];
        } else if (currentRow) {
          if (allowIdCheck && anyStdId) {
            inCrossRefBlock = false;
            gridInCrossRefBlock = false;
            flushRow();
            pendingRem = [];
          } else {
            if (col1) currentRow.confParts.push(col1);
            if (col2) currentRow.remParts.push(col2);
          }
        } else if (!col0 && !col1 && col2) {
          pendingRem.push(col2);
        }
      }
    };

    if (wideH.length >= 3) {
      const tableBottomY = wideH[wideH.length - 1];
      const bands = [];
      bands.push({ top: Infinity, bot: wideH[0] });
      for (let k = 0; k < wideH.length - 1; k++) {
        bands.push({ top: wideH[k], bot: wideH[k + 1] });
      }
      if (tableBottomY > 42) {
        bands.push({ top: tableBottomY, bot: 38 });
      }

      const usedLineSet = new Set();
      let pendingHeaderSplitCols = '';
      for (const band of bands) {
        const bandLines = lines.filter(
          (ln) =>
            !usedLineSet.has(ln) &&
            ln.y <= band.top + 1.5 &&
            ln.y > band.bot + 1.5 &&
            ln.text &&
            !isChromeLine(ln, pd.height)
        );
        for (const ln of bandLines) usedLineSet.add(ln);
        if (bandLines.length === 0) continue;

        const fullBandText = bandLines.map((l) => l.text).join(' ').trim();
        const col0LineObjs = bandLines
          .map((l) => {
            const items = l.items.filter((it) => it.x < confX);
            return {
              text: joinPdfLineItems(items),
              startX: items.length ? Math.min(...items.map((it) => it.x)) : Infinity,
            };
          })
          .filter((o) => Boolean(o.text));
        const col0Lines = col0LineObjs.map((o) => o.text);
        const col1Lines = bandLines
          .map((l) => joinPdfLineItems(l.items.filter((it) => it.x >= confX && it.x < remX)))
          .filter(Boolean);
        const col2Lines = bandLines
          .map((l) => joinPdfLineItems(l.items.filter((it) => it.x >= remX)))
          .filter(Boolean);

        const hasHeaderCriteria = col0Lines.some((t) =>
          /^(?:Criteria|Checkpoint|Success\s+Criterion|WCAG\s+2\.\d\s+(?:Checkpoint|Success\s+Criterion))\b/i.test(t)
        );
        const col12Joined = [...col1Lines, ...col2Lines].join(' ');
        const combinedHeaderCols = [pendingHeaderSplitCols, col12Joined].filter(Boolean).join(' ');
        const hasHeaderCols = /\b(Conformance|Evaluation|Remarks|Explanations?)\b/i.test(combinedHeaderCols);
        if (
          !hasHeaderCriteria &&
          col0Lines.some((t) => /^WCAG\s+2\.\s*\d\b/i.test(t)) &&
          /\b(?:Conformance|Evaluation)\b/i.test(col12Joined)
        ) {
          pendingHeaderSplitCols = col12Joined;
          continue;
        }
        pendingHeaderSplitCols = '';
        if (hasHeaderCriteria && hasHeaderCols) {
          if (
            /\b(?:Level|WCAG\s+Level)\b/i.test(combinedHeaderCols) &&
            /\bEvaluation\b/i.test(combinedHeaderCols) &&
            !/\b(?:Remarks|Explanations?)\b/i.test(combinedHeaderCols)
          ) {
            flushRow();
            pendingRem = [];
            inTable = false;
            continue;
          }
          const topY = bandLines[0]?.y ?? Infinity;
          const restLines = lines.filter((l) => l.y <= topY + 2);
          const nextHdr = restLines.findIndex((l, j) => j > 2 && isTableHeaderAt(restLines, j));
          const segSlice = nextHdr > 2 ? restLines.slice(0, nextHdr) : restLines;
          activeBounds = calibrateBoundsForLines(segSlice, pd.grid.vEdges, activeBounds);
          ({ confX, remX, usedVectorCols } = activeBounds);
          inTable = true;
          pendingRem = [];
          continue;
        }

        const isBandSubheaderRow =
          col1Lines.some((t) => HEADING_PLACEHOLDER_PATTERN.test(t)) ||
          (col0Lines.length > 0 && /^\d{1,3}\s+[A-Z]/.test(col0Lines[0]) && !extractCriterionId(col0Lines[0]));
        if (SECTION_DIVIDER_RX.test(fullBandText) || isBandSubheaderRow) {
          flushRow();
          pendingRem = [];
          gridInCrossRefBlock = false;
          if (/^Legal\s+Disclaimer/i.test(fullBandText)) inTable = false;
          continue;
        }

        if (!inTable) continue;

        // If a band contains 2+ top-level unindented criterion rows (missing interior horizontal border),
        // split this band line-by-line rather than dropping the 2nd+ criterion.
        const multiIdsInBand = [];
        for (const o of col0LineObjs) {
          if (CROSS_REF_START_RX.test(o.text)) break;
          if (/^[\u2022\u25CF\u25E6\-*]\s/.test(o.text) || o.startX > docBaseCol0X + 14) continue;
          if (gridInCrossRefBlock && CROSS_REF_ONLY_LINE_RX.test(o.text)) continue;
          const cid = extractCriterionId(o.text, { allowOutOfSubset: true });
          if (cid) multiIdsInBand.push(cid);
        }
        if (new Set(multiIdsInBand).size >= 2) {
          processLinesFallback(bandLines);
          continue;
        }

        const bandHasCrossRef = col0LineObjs.some(
          (o) => CROSS_REF_START_RX.test(o.text) || CROSS_REF_ONLY_LINE_RX.test(o.text)
        );
        const { cid, outOfCatalog } = inspectCol0LinesForId(col0LineObjs, gridInCrossRefBlock);
        if (cid) {
          flushRow();
          gridInCrossRefBlock = bandHasCrossRef;
          if (/^(302|602|603)\./.test(cid)) saw508 = true;
          if (/^12\./.test(cid)) sawEu = true;
          currentRow = {
            criterionId: cid,
            usedVectorCols,
            confParts: [...col1Lines],
            remParts: [...pendingRem, ...col2Lines],
          };
          pendingRem = [];
        } else if (outOfCatalog) {
          flushRow();
          gridInCrossRefBlock = false;
          pendingRem = [];
        } else if (currentRow) {
          if (bandHasCrossRef) gridInCrossRefBlock = true;
          if (col1Lines.length > 0) currentRow.confParts.push(...col1Lines);
          if (col2Lines.length > 0) currentRow.remParts.push(...col2Lines);
        } else if (col0Lines.length === 0 && col1Lines.length === 0 && col2Lines.length > 0) {
          pendingRem.push(...col2Lines);
        }
      }
      continue;
    }

    processLinesFallback(lines);
  }
  flushRow();

  if (parsedEntries.length < 3) {
    throw new Error(
      'Could not extract structured VPAT criteria rows from this PDF (it may be scanned images or use a non-standard visual layout). Upload the source Word .docx or OpenACR .yaml for exact row-by-row auditing.'
    );
  }

  meta.edition = detectEditionFromSources(headerJoined, parsedEntries);
  meta.wcagVersion = detectWcagVersionFromSources(headerJoined, parsedEntries);

  const uniqueCount = new Set(parsedEntries.map((e) => e.criterionId)).size;
  const duplicates = summarizeDuplicates(parsedEntries);

  return {
    schemaVersion: 'veriacr/1.0',
    importedFrom: {
      format: 'pdf',
      filename,
      parsedCriteriaCount: uniqueCount,
      rawRowCount: parsedEntries.length,
      duplicates,
      heuristicNotice:
        'PDF parsed locally via Mozilla PDF.js text-coordinate and vector table extraction. Because PDFs lack native semantic markup, confirm any flagged layout/blank-remark findings against your source Word .docx or OpenACR .yaml.',
    },
    meta,
    entries: parsedEntries,
  };
}
