/**
 * VeriACR Importers (100% Zero-Dependency, Browser + Node v20+ Isomorphic)
 * 1. Real Microsoft Word (.docx) VPAT® 2.4 / 2.5 / 2.5Rev Parser (STORE + DEFLATE)
 * 2. GSA OpenACR & VeriACR YAML Parser
 *
 * Honesty Principle: Importers NEVER fabricate missing rows and NEVER silently swallow duplicate rows.
 * Returned `entries[]` faithfully reflects what existed in the source file so `lintACR` and `diffACRs`
 * can detect empty tables, missing required criteria, and duplicate/conflicting rows accurately.
 */

import { ALL_CRITERIA_MAP } from './catalog.mjs';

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

function normalizeConformanceFromCell(rawCell) {
  const text = String(rawCell || '').trim();
  if (!text) return '';

  const webLine = text
    .split(/\r?\n/)
    .find((l) => /^web\s*:/i.test(l.trim()));
  const target = webLine ? webLine.replace(/^web\s*:/i, '').trim() : text.split(/\r?\n/)[0].trim();

  const lower = target.toLowerCase();
  if (lower === 'supports') return 'Supports';
  if (lower === 'partially supports') return 'Partially Supports';
  if (lower === 'does not support') return 'Does Not Support';
  if (lower === 'not applicable' || lower === 'n/a') return target === 'N/A' ? 'N/A' : 'Not Applicable';
  if (lower === 'not evaluated') return 'Not Evaluated';
  return target;
}

function extractCriterionId(firstCell) {
  const s = String(firstCell || '').trim();
  const m = /^(?:SC\s+)?(\d{1,3}\.\d{1,2}(?:\.\d{1,2})?)\b/i.exec(s);
  if (!m) return null;
  const candidate = m[1];
  return ALL_CRITERIA_MAP.has(candidate) ? candidate : null;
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
        const criterionId = extractCriterionId(cells[0]);
        if (!criterionId) continue;
        if (/^(302|602|603)\./.test(criterionId)) saw508 = true;
        if (/^12\./.test(criterionId)) sawEu = true;

        const conformance = normalizeConformanceFromCell(cells[confCol]);
        const remarks = (cells[remCol] || '').trim();
        const remediation = parseRemediationInline(remarks);

        parsedEntries.push({
          criterionId,
          conformance,
          remarks,
          remediation,
          autoEvidence: null,
          manualVerified: conformance !== 'Needs Manual Review' && conformance !== '',
        });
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

  if (saw508 && sawEu) meta.edition = 'INT';
  else if (saw508) meta.edition = '508';
  else if (sawEu) meta.edition = 'EU';
  else meta.edition = 'WCAG';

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
    const r = rank[lvl] ?? 3;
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

    parsedEntries.push({
      criterionId: id,
      conformance: finalConformance,
      remarks: finalRemarks,
      remediation:
        currentCrit.remediation &&
        (currentCrit.remediation.targetDate || currentCrit.remediation.ticket || currentCrit.remediation.workaround)
          ? currentCrit.remediation
          : null,
      autoEvidence: null,
      manualVerified: Boolean(finalConformance && finalConformance !== 'Needs Manual Review'),
    });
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
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const m = /\b(Partially\s*Supports|Does\s*Not\s*Support|Not\s*Applicable|Not\s*Evaluated|Mostly\s*Compliant|Fully\s*Compliant|Supports|N\/A)\b/i.exec(text);
  if (!m) return text;
  const low = m[1].replace(/\s+/g, ' ').toLowerCase();
  if (low === 'supports') return 'Supports';
  if (low === 'partially supports') return 'Partially Supports';
  if (low === 'does not support') return 'Does Not Support';
  if (low === 'not applicable') return 'Not Applicable';
  if (low === 'not evaluated') return 'Not Evaluated';
  if (low === 'n/a') return 'N/A';
  return m[1].trim();
}

/**
 * Parse a real PDF VPAT / ACR file locally without uploading bytes,
 * using vendored Mozilla PDF.js for accurate /ToUnicode CMap decoding and (x, y) table layout.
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
  } catch (err) {
    throw new Error(
      `Could not open PDF via PDF.js (${err?.message || 'corrupt or encrypted PDF'}). Upload the source Word .docx or OpenACR .yaml for exact auditing.`
    );
  }

  const pageLines = [];
  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const tc = await page.getTextContent();
    const rawItems = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4];
      const y = it.transform[5];
      const h = Math.abs(it.transform[3]) || Math.abs(it.height) || 10;
      const w = it.width || 0;
      rawItems.push({ str: it.str, x, y, w, h });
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
  }

  const isRunningChrome = (t) =>
    /^Page\s+\d+\s+of\s+\d+$/i.test(t) ||
    /^\d{1,3}$/.test(t) ||
    /^_{5,}$/.test(t) ||
    /^["“]?Voluntary Product Accessibility Template/i.test(t) ||
    /registered service marks of/i.test(t) ||
    /service marks of the Information Technology/i.test(t) ||
    /Level Access\s*\|\s*Client/i.test(t);

  const isTableHeaderLine = (idx) => {
    const ln = pageLines[idx];
    if (!ln) return false;
    const hasStandaloneCriteria = ln.items.some((it) => /^Criteria\b/i.test(it.str.trim()));
    if (!hasStandaloneCriteria) return false;
    const win = pageLines.slice(idx, idx + 3).map((l) => l.text).join(' ');
    return /\b(Conformance|Evaluation|Remarks)\b/i.test(win);
  };

  let firstTableIdx = -1;
  for (let i = 0; i < pageLines.length; i++) {
    if (isTableHeaderLine(i)) {
      firstTableIdx = i;
      break;
    }
  }
  if (firstTableIdx === -1) firstTableIdx = Math.min(pageLines.length, 80);

  const headerLines = pageLines
    .slice(0, firstTableIdx)
    .map((l) => l.text)
    .filter((t) => t && !isRunningChrome(t));
  const headerJoined = headerLines.join('\n');

  const sectionLabels = [
    { key: 'productNameRaw', rx: /^Name\s+of\s+Product(?:\s*[/&]\s*Version)?\s*[:|-]?\s*(.*)$/i },
    { key: 'reportDateRaw', rx: /^Report\s+Date\s*[:|-]?\s*(.*)$/i },
    { key: 'productDescription', rx: /^Product\s+Description\s*[:|-]?\s*(.*)$/i },
    { key: 'vendorName', rx: /^(?:Vendor|Organization|Company)(?:\s*Name)?\s*[:|-]?\s*(.*)$/i },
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

  // Detect WCAG 2.1 vs 2.2 accurately (respecting "WCAG 2.2 Level A (No)")
  let wcagVersion = '2.2';
  const has22No = /Web\s+Content\s+Accessibility\s+Guidelines\s+2\.2[\s\S]{0,140}Level\s+A\s*[\(\-: ]*No\b/i.test(headerJoined);
  const has22Yes = /Web\s+Content\s+Accessibility\s+Guidelines\s+2\.2[\s\S]{0,140}Level\s+A\s*[\(\-: ]*Yes\b/i.test(headerJoined);
  const has21Yes = /Web\s+Content\s+Accessibility\s+Guidelines\s+2\.1[\s\S]{0,140}Level\s+A\s*[\(\-: ]*Yes\b/i.test(headerJoined);
  const has20Yes = /Web\s+Content\s+Accessibility\s+Guidelines\s+2\.0[\s\S]{0,140}Level\s+A\s*[\(\-: ]*Yes\b/i.test(headerJoined);
  const explicit21Prose = /\bWCAG\s*2\.1\b/i.test(headerJoined) && !/\bWCAG\s*2\.2\b/i.test(headerJoined);
  if (has22No || explicit21Prose || (!has22Yes && (has21Yes || has20Yes || /VPAT[^\n]*2\.4\b/i.test(headerJoined)))) {
    wcagVersion = '2.1';
  }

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
  if (!meta.vendorName && meta.contactEmail) {
    const dom = meta.contactEmail.split('@')[1] || '';
    const base = dom.split('.')[0] || '';
    if (base && !['gmail', 'outlook', 'yahoo', 'hotmail', 'icloud'].includes(base.toLowerCase())) {
      meta.vendorName = base.charAt(0).toUpperCase() + base.slice(1);
    }
  }
  if (!meta.productName && headerLines[0]) {
    meta.productName = headerLines[0].replace(/Accessibility Conformance Report/i, '').trim() || filename.replace(/\.pdf$/i, '');
  }

  // Self-calibrate column X boundaries from BOTH table headers and actual conformance values
  const confHeaderStarts = [];
  const confHeaderEnds = [];
  const remHeaderStarts = [];
  const statusStarts = [];
  const statusEnds = [];
  const statusExactRe = /^(Supports|Partially\s*Supports|Does\s*Not\s*Support|Not\s*Applicable|Not\s*Evaluated|Partially|Does\s*Not)$/i;

  for (let idx = firstTableIdx; idx < pageLines.length; idx++) {
    const ln = pageLines[idx];
    if (isTableHeaderLine(idx)) {
      for (const l2 of pageLines.slice(idx, idx + 2)) {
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
    const leftPrefix = joinPdfLineItems(ln.items.filter((it) => it.x < 190));
    if (extractCriterionId(leftPrefix)) {
      for (const it of ln.items) {
        if (it.x >= 150 && statusExactRe.test(it.str.trim())) {
          statusStarts.push(it.x);
          statusEnds.push(it.x + it.w);
        }
      }
    }
  }

  let defaultConfX = statusStarts.length
    ? Math.min(...statusStarts) - 8
    : confHeaderStarts.length
      ? Math.min(...confHeaderStarts) - 10
      : 210;
  if (confHeaderStarts.length) {
    defaultConfX = Math.min(defaultConfX, Math.min(...confHeaderStarts) - 8);
  }

  // Key geometry insight: "Remarks and Explanations" headers are often centered inside Column 2,
  // while actual Remarks body text starts left-aligned just past the right edge of Column 1 ("Conformance Level").
  const col1RightEdge = Math.max(
    confHeaderEnds.length ? Math.max(...confHeaderEnds) : 0,
    statusEnds.length ? Math.max(...statusEnds) : 0
  );
  const remHeaderMin = remHeaderStarts.length ? Math.min(...remHeaderStarts) - 8 : 0;
  let defaultRemX =
    col1RightEdge > defaultConfX + 40
      ? remHeaderMin > col1RightEdge + 6
        ? Math.min(col1RightEdge + 8, remHeaderMin)
        : col1RightEdge + 8
      : remHeaderMin > defaultConfX + 45
        ? remHeaderMin
        : defaultConfX + 115;

  let confX = defaultConfX;
  let remX = defaultRemX;
  let inTable = false;
  let currentRow = null;
  let pendingRem = [];
  const parsedEntries = [];
  let saw508 = false;
  let sawEu = false;

  const flushRow = () => {
    if (!currentRow) return;
    let confRaw = currentRow.confParts.join(' ').replace(/\s+/g, ' ').trim();
    let remRaw = currentRow.remParts.join(' ').replace(/\s+/g, ' ').trim();

    const statusLead = /^(Partially\s*Supports|Does\s*Not\s*Support|Not\s*Applicable|Not\s*Evaluated|Supports)\b(.*)$/i;
    if (!confRaw && remRaw) {
      const rm = statusLead.exec(remRaw);
      if (rm) {
        confRaw = rm[1];
        remRaw = rm[2].trim();
      }
    }
    if (!confRaw && currentRow.col0Tail) {
      const cm = /\b(Partially\s*Supports|Does\s*Not\s*Support|Not\s*Applicable|Not\s*Evaluated|Supports)\b/i.exec(currentRow.col0Tail);
      if (cm) confRaw = cm[1];
    }

    const conformance = normalizePdfConformanceCell(confRaw);
    parsedEntries.push({
      criterionId: currentRow.criterionId,
      conformance,
      remarks: remRaw,
      remediation: parseRemediationInline(remRaw),
      autoEvidence: null,
      manualVerified: conformance !== 'Needs Manual Review' && conformance !== '',
    });
    currentRow = null;
  };

  for (let idx = firstTableIdx; idx < pageLines.length; idx++) {
    const ln = pageLines[idx];
    const t = ln.text;
    if (!t || isRunningChrome(t)) continue;

    if (isTableHeaderLine(idx)) {
      flushRow();
      pendingRem = [];
      inTable = true;
      const nextT = pageLines[idx + 1]?.text || '';
      if (/\b(Level|Explanations)\b/i.test(nextT) && !extractCriterionId(nextT) && !/\bCriteria\b/i.test(nextT)) {
        idx++;
      }
      continue;
    }

    if (/^(?:Table\s+\d+\s*:|Chapter\s+\d+\s*:|Legal\s+Disclaimer|Notes\s*:|WCAG\s+2\.x\s+Report|Revised\s+Section\s+508\s+Report|EN\s+301\s+549\s+Report)/i.test(t)) {
      flushRow();
      pendingRem = [];
      if (/^Legal\s+Disclaimer/i.test(t)) inTable = false;
      continue;
    }

    if (!inTable) continue;

    const col0 = joinPdfLineItems(ln.items.filter((it) => it.x < confX));
    const col1 = joinPdfLineItems(ln.items.filter((it) => it.x >= confX && it.x < remX));
    const col2 = joinPdfLineItems(ln.items.filter((it) => it.x >= remX));

    const cid = extractCriterionId(col0);
    if (cid) {
      flushRow();
      if (/^(302|602|603)\./.test(cid)) saw508 = true;
      if (/^12\./.test(cid)) sawEu = true;
      currentRow = {
        criterionId: cid,
        col0Tail: col0,
        confParts: col1 ? [col1] : [],
        remParts: [...pendingRem, ...(col2 ? [col2] : [])],
      };
      pendingRem = [];
    } else if (currentRow) {
      // Stop accumulating if an out-of-scope criterion (e.g., Level AAA 1.2.6 or EN 9.x) starts in col0
      if (/^(?:SC\s+)?\d{1,3}\.\d{1,2}(?:\.\d{1,2})?(?:\.\d{1,2})?\b/.test(col0)) {
        flushRow();
        pendingRem = [];
      } else {
        if (col1) currentRow.confParts.push(col1);
        if (col2) currentRow.remParts.push(col2);
      }
    } else if (!col0 && !col1 && col2) {
      // Vertically-centered first row (e.g., AIM PDF where Remarks starts slightly above Criteria text)
      pendingRem.push(col2);
    }
  }
  flushRow();

  if (parsedEntries.length < 3) {
    throw new Error(
      'Could not extract structured VPAT criteria rows from this PDF (it may be scanned images or use a non-standard visual layout). Upload the source Word .docx or OpenACR .yaml for exact row-by-row auditing.'
    );
  }

  if (saw508 && sawEu) meta.edition = 'INT';
  else if (saw508) meta.edition = '508';
  else if (sawEu) meta.edition = 'EU';
  else meta.edition = 'WCAG';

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
        'PDF parsed locally via Mozilla PDF.js text-coordinate extraction. Because PDFs lack native table markup, confirm any flagged layout/blank-remark findings against your source Word .docx or OpenACR .yaml.',
    },
    meta,
    entries: parsedEntries,
  };
}
