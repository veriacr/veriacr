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
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(s);
  if (iso) return iso[1];
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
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
// 3. Browser-Local PDF VPAT Text Parser (Zero Dependencies)
// ============================================================
async function inflateZlib(compressedBytes) {
  return decompressStreamBytes('deflate', compressedBytes);
}

function decodePdfLiteralString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    if (i >= raw.length) break;
    const esc = raw[i];
    if (esc === 'n') out += '\n';
    else if (esc === 'r') out += ' ';
    else if (esc === 't') out += ' ';
    else if (esc === 'b' || esc === 'f') continue;
    else if (esc === '\r') {
      if (raw[i + 1] === '\n') i++;
    } else if (esc === '\n') {
      continue;
    } else if (/[0-7]/.test(esc)) {
      let oct = esc;
      if (/[0-7]/.test(raw[i + 1] || '')) oct += raw[++i];
      if (/[0-7]/.test(raw[i + 1] || '')) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else {
      out += esc;
    }
  }
  return out;
}

function decodePdfHexString(hex) {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length < 2) return '';
  if (clean.startsWith('FEFF') && clean.length % 4 === 0) {
    let out = '';
    for (let i = 4; i + 3 < clean.length; i += 4) {
      const code = parseInt(clean.slice(i, i + 4), 16);
      if (code >= 32) out += String.fromCharCode(code);
    }
    return out;
  }
  let out = '';
  for (let i = 0; i + 1 < clean.length; i += 2) {
    const code = parseInt(clean.slice(i, i + 2), 16);
    if (code >= 32 && code <= 126) out += String.fromCharCode(code);
  }
  return out;
}

function extractTextFromPdfStream(streamText) {
  if (!/\bBT\b/.test(streamText) && !/\bTj\b|\bTJ\b/.test(streamText)) return '';
  const lines = [];
  let curLine = '';
  const flushLine = () => {
    const clean = curLine.replace(/[ \t]+/g, ' ').trim();
    if (clean) lines.push(clean);
    curLine = '';
  };

  let i = 0;
  const n = streamText.length;
  while (i < n) {
    const ch = streamText[i];
    if (ch === '(') {
      let depth = 1;
      let buf = '';
      i++;
      while (i < n && depth > 0) {
        const c = streamText[i];
        if (c === '\\') {
          buf += c + (streamText[i + 1] || '');
          i += 2;
          continue;
        }
        if (c === '(') depth++;
        else if (c === ')') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        buf += c;
        i++;
      }
      curLine += decodePdfLiteralString(buf);
      continue;
    }
    if (ch === '<' && streamText[i + 1] !== '<') {
      const end = streamText.indexOf('>', i + 1);
      if (end !== -1 && end - i < 4096) {
        curLine += decodePdfHexString(streamText.slice(i + 1, end));
        i = end + 1;
        continue;
      }
    }
    if (ch === 'T' && i + 1 < n) {
      const op = streamText.slice(i, i + 2);
      if (op === 'Td' || op === 'TD' || op === 'Tm' || op === 'T*') {
        flushLine();
        i += 2;
        continue;
      }
    }
    if (ch === 'E' && streamText[i + 1] === 'T' && (i === 0 || /\s/.test(streamText[i - 1]))) {
      flushLine();
      i += 2;
      continue;
    }
    i++;
  }
  flushLine();
  return lines.join('\n');
}

function indexOfAscii(haystack, needle, start = 0) {
  const nb = typeof needle === 'string' ? [...needle].map((c) => c.charCodeAt(0)) : needle;
  outer: for (let i = start; i <= haystack.length - nb.length; i++) {
    for (let j = 0; j < nb.length; j++) {
      if (haystack[i + j] !== nb[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/**
 * Parse a real PDF VPAT / ACR file locally without uploading bytes.
 * Supports uncompressed and FlateDecode (zlib) text streams.
 */
export async function parsePdfVpat(bufferOrBytes, filename = 'uploaded-vpat.pdf') {
  const bytes = bufferOrBytes instanceof Uint8Array ? bufferOrBytes : new Uint8Array(bufferOrBytes);
  const latin1 = new TextDecoder('latin1');
  if (bytes.length < 16 || !latin1.decode(bytes.subarray(0, 8)).startsWith('%PDF-')) {
    throw new Error('Not a valid PDF file (%PDF- header missing).');
  }

  const streamTextBlocks = [];
  let pos = 0;
  while (pos < bytes.length) {
    const sIdx = indexOfAscii(bytes, 'stream', pos);
    if (sIdx === -1) break;
    const prevCh = sIdx > 0 ? bytes[sIdx - 1] : 10;
    const afterKw = bytes[sIdx + 6];
    if (![10, 13, 32, 62].includes(prevCh) || (afterKw !== 10 && afterKw !== 13)) {
      pos = sIdx + 6;
      continue;
    }
    let dataStart = sIdx + 6;
    if (bytes[dataStart] === 13 && bytes[dataStart + 1] === 10) dataStart += 2;
    else if (bytes[dataStart] === 10 || bytes[dataStart] === 13) dataStart += 1;

    const eIdx = indexOfAscii(bytes, 'endstream', dataStart);
    if (eIdx === -1) break;
    const rawWindow = latin1.decode(bytes.subarray(Math.max(0, sIdx - 500), sIdx));
    const dictStart = rawWindow.lastIndexOf('<<');
    const dictSlice = dictStart !== -1 ? rawWindow.slice(dictStart) : rawWindow;
    pos = eIdx + 9;
    if (/\/Subtype\s*\/Image\b/i.test(dictSlice)) continue;

    let rawEnd = eIdx;
    while (rawEnd > dataStart && (bytes[rawEnd - 1] === 10 || bytes[rawEnd - 1] === 13)) rawEnd--;
    const rawSlice = bytes.subarray(dataStart, rawEnd);
    let contentText = '';
    if (/\/FlateDecode\b/i.test(dictSlice) || (rawSlice.length > 2 && rawSlice[0] === 0x78)) {
      try {
        const dec = await inflateZlib(rawSlice);
        contentText = latin1.decode(dec);
      } catch {
        continue;
      }
    } else {
      contentText = latin1.decode(rawSlice);
    }
    const extracted = extractTextFromPdfStream(contentText);
    if (extracted) streamTextBlocks.push(extracted);
  }

  const fullText = streamTextBlocks.join('\n').trim();
  const textLines = fullText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const meta = {
    productName: '',
    productVersion: '',
    reportDate: '',
    vendorName: '',
    contactEmail: '',
    productDescription: '',
    edition: 'WCAG',
    wcagVersion: /VPAT[^\n]*2\.4\b|WCAG\s*2\.1\b/i.test(fullText) && !/WCAG\s*2\.2\b/i.test(fullText) ? '2.1' : '2.2',
    scopeUrls: [],
    evaluationMethods: [],
    assistiveTechMatrix: [],
    notes: '',
  };

  for (let i = 0; i < textLines.length; i++) {
    const line = textLines[i];
    const next = textLines[i + 1] || '';
    const pick = (rx) => {
      const m = rx.exec(line);
      if (!m) return null;
      const tail = line.slice(m[0].length).replace(/^[:\s-]+/, '').trim();
      return tail || next;
    };
    if (!meta.productName && /^Name of Product\/?Version/i.test(line)) {
      const val = pick(/^Name of Product\/?Version/i) || '';
      const vm = /\bv?(\d+\.\d+(?:\.\d+)?)\b/.exec(val);
      meta.productName = vm ? val.replace(vm[0], '').trim() : val;
      if (vm) meta.productVersion = vm[1];
    } else if (!meta.reportDate && /^Report Date/i.test(line)) {
      meta.reportDate = parseDateBestEffort(pick(/^Report Date/i));
    } else if (!meta.vendorName && /^(?:Vendor|Organization|Company)/i.test(line)) {
      meta.vendorName = pick(/^(?:Vendor|Organization|Company)(?:\s*Name)?/i) || '';
    } else if (!meta.contactEmail && /^Contact Information/i.test(line)) {
      const c = pick(/^Contact Information/i) || '';
      const em = /[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/.exec(c);
      if (em) meta.contactEmail = em[0];
    } else if (/^Evaluation Methods Used/i.test(line)) {
      const val = pick(/^Evaluation Methods Used/i);
      if (val) meta.evaluationMethods.push(val);
    } else if (!meta.notes && /^Notes\b/i.test(line)) {
      meta.notes = pick(/^Notes\b/i) || '';
    }
  }

  if (!meta.contactEmail) {
    const em = /[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/.exec(fullText);
    if (em) meta.contactEmail = em[0];
  }
  if (!meta.productName && textLines[0]) {
    meta.productName = textLines[0].replace(/Accessibility Conformance Report/i, '').trim() || filename.replace(/\.pdf$/i, '');
  }

  const confRegex = /\b(Partially Supports|Does Not Support|Not Applicable|Not Evaluated|Mostly Compliant|Fully Compliant|Supports|N\/A)\b/i;
  const parsedEntries = [];
  let saw508 = false;
  let sawEu = false;

  for (let i = 0; i < textLines.length; i++) {
    const line = textLines[i];
    const critId = extractCriterionId(line);
    if (!critId) continue;

    // Avoid treating inline cross-references inside remarks (e.g. "See 602.3", "12.1.2 Electronic Docs :") as separate criterion rows.
    const prevLine = i > 0 ? textLines[i - 1] : '';
    const isCrossRefStyle =
      /^(602|603|12)\./.test(critId) &&
      (/\b(?:see|applies to|electronic docs?|authoring|section)\b[:\s]*$/i.test(prevLine) ||
        /^[\d.]+[\s,;:]*$/i.test(line));
    if (isCrossRefStyle && parsedEntries.length > 0) continue;

    if (/^(302|602|603)\./.test(critId)) saw508 = true;
    if (/^12\./.test(critId)) sawEu = true;

    let chunk = line;
    let j = i + 1;
    while (j < textLines.length && j <= i + 4 && !extractCriterionId(textLines[j])) {
      chunk += ' ' + textLines[j];
      j++;
    }
    const cm = confRegex.exec(chunk);
    const rawConf = cm ? cm[1] : '';
    const conformance = normalizeConformanceFromCell(rawConf);
    const remarksRaw = cm ? chunk.slice(cm.index + cm[0].length).replace(/^[:\s-|]+/, '').trim() : '';

    parsedEntries.push({
      criterionId: critId,
      conformance,
      remarks: remarksRaw,
      remediation: parseRemediationInline(remarksRaw),
      autoEvidence: null,
      manualVerified: conformance !== 'Needs Manual Review' && conformance !== '',
    });
    i = j - 1;
  }

  const hasReadableVpatKeywords = /\b(VPAT|Accessibility Conformance Report|Conformance Level|Section 508|EN 301 549|WCAG)\b/i.test(fullText);
  if (parsedEntries.length < 3 && (fullText.length < 200 || !hasReadableVpatKeywords)) {
    throw new Error('Could not extract readable VPAT text from this PDF (likely scanned images or custom font glyph encoding without standard Unicode mapping). Export or save as Word .docx or OpenACR .yaml for exact auditing.');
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
    },
    meta,
    entries: parsedEntries,
  };
}
