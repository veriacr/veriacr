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

async function inflateRaw(compressedBytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is required to read compressed .docx files.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(compressedBytes);
  writer.close();
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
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
  const ticketMatch = /\b(?:Tracking|Ticket)\s*:\s*([A-Z0-9_-]+)/i.exec(raw);
  const dateMatch = /\b(?:Target\s*Fix|Target\s*Date|ETA)\s*:\s*([0-9]{4}-[0-9Q]{2}(?:-[0-9]{2})?)/i.exec(raw);
  const waMatch = /\bWorkaround\s*:\s*([^|\]]+)/i.exec(raw);
  if (!ticketMatch && !dateMatch && !waMatch) return null;
  return {
    ticket: ticketMatch ? ticketMatch[1].trim() : '',
    targetDate: dateMatch ? dateMatch[1].trim() : '',
    workaround: waMatch ? waMatch[1].trim() : '',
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

  for (const rows of tables) {
    // Skip Remediation Roadmap summary table so its rows aren't double-counted as duplicate criteria!
    const headerCells = (rows[0] || []).map((c) => c.toLowerCase());
    const isRoadmapTable =
      headerCells.some((h) => h.includes('target date')) &&
      headerCells.some((h) => h.includes('ticket') || h.includes('workaround'));
    if (isRoadmapTable) continue;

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

        const conformance = normalizeConformanceFromCell(cells[1]);
        const remarks = (cells[2] || '').trim();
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
