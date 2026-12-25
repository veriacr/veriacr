/**
 * VeriACR Core Engine
 * 1. Evidence-First axe-core / Playwright JSON Importer (with anti-fake-"Supports" guardrail)
 * 2. Deterministic Higher-Ed & State Procurement Red-Flag Linter (Structural Integrity + 10 Rules + Hard Score Invariants)
 * 3. Release-to-Release ACR Version Diff Generator (Improved, Regressed, Removed, Added, Remarks/Remediation Changes)
 */

import {
  EDITIONS,
  WCAG_CRITERIA,
  OFFICIAL_CONFORMANCE_LEVELS,
  CORE_WEB_CRITERIA,
  ALL_CRITERIA_MAP,
  SECTION_508_CHAPTER_3,
  SECTION_508_CHAPTER_6,
  EN301549_CHAPTER_12,
  RECOGNIZED_WCAG_AAA_IDS,
  getCriteriaForEdition,
  isHeadingPlaceholderTerm,
  isOfficialCrossReferenceTerm,
  isRecognizedOutOfSubsetCriterionId,
} from './catalog.mjs';

const WCAG_ID_SET = new Set(WCAG_CRITERIA.map((c) => c.id));

const OVERLAY_PATTERNS = [
  /\baccessibe\b/i,
  /\buserway\b/i,
  /\baudioeye\b/i,
  /\bequalweb\s+widget\b/i,
  /\baccessibility\s+overlay\b/i,
  /\baccessibility\s+widget\b/i,
  /\bone[- ]line\s+of\s+code\b/i,
];

const BOILERPLATE_REMARKS = [
  /^n\/?a\.?$/i,
  /^none\.?$/i,
  /^minor\s+exceptions?\.?$/i,
  /^mostly\s+support(ed|s)\.?$/i,
  /^compliant\.?$/i,
  /^supports?\.?$/i,
  /^passes?\.?$/i,
  /^tested\s+and\s+verified\.?$/i,
  /^a\s+few\s+elements\s+may\s+vary\.?$/i,
  /^see\s+above\.?$/i,
  /^tbd\.?$/i,
];

const ASSISTIVE_TECH_PATTERNS = [
  /\bnvda\b/i,
  /\bjaws\b/i,
  /\bvoiceover\b/i,
  /\btalkback\b/i,
  /\bnarrator\b/i,
  /\borca\b/i,
  /\bkeyboard[- ]only\b/i,
  /\bmanual\s+keyboard\b/i,
  /\bzoomtext\b/i,
  /\bdragon\b/i,
];

const GENERIC_MANUAL_TESTING_PATTERNS = [
  /\bmanual\s+(?:test(?:ing)?|eval(?:uation)?|audit(?:ing)?|verif(?:y|ication)|inspection|walkthrough|review)\b/i,
  /\bscreen\s+reader\b/i,
  /\bassistive\s+technolog(?:y|ies)\b/i,
  /\busability\s+testing\b/i,
  /\bpeople\s+with\s+disabilities\b/i,
  /\b(?:expert|human|source[- ]code)\s+(?:review|inspection|audit(?:ing)?|eval(?:uation)?)\b/i,
];

const SCRUB_AT_NEGATIONS = (txt) =>
  String(txt || '')
    .replace(
      /\b(?:no|not|without|never|excluding|excludes?)\s+(?:[a-z0-9-]+\s+){0,2}(?:nvda|jaws|voiceover|talkback|narrator|orca|zoomtext|dragon|screen\s+reader|keyboard[- ]only|manual\s+keyboard|manual\s+test(?:ing)?)(?:\s+(?:or|and)\s+(?:nvda|jaws|voiceover|talkback|narrator|orca|zoomtext|dragon|screen\s+reader))*/gi,
      ''
    )
    .replace(
      /\b(?:nvda|jaws|voiceover|talkback|narrator|orca|zoomtext|dragon|screen\s+reader|keyboard[- ]only)(?:\s+(?:or|and)\s+(?:nvda|jaws|voiceover|talkback|narrator|orca|zoomtext|dragon))?\s+(?:was|were|is|are)?\s*not\s+(?:used|tested|evaluated|run|included)\b/gi,
      ''
    );

const SCRUB_OVERLAY_NEGATIONS = (txt) =>
  String(txt || '')
    .replace(
      /\b(?:does\s+not|do\s+not|did\s+not|without|no|never|not|avoid(?:s|ing)?)\s+(?:use|rely\s+on|using|include|deploy|have|install)?\s*(?:an?\s+|any\s+)?(?:third[- ]party\s+)?(?:accessibility\s+)?(?:accessibe|userway|audioeye|equalweb\s+widget|accessibility\s+overlay|accessibility\s+widget|overlay|widget)s?\b/gi,
      ''
    )
    .replace(
      /\b(?:accessibe|userway|audioeye|equalweb\s+widget|accessibility\s+overlay|accessibility\s+widget|overlay|widget)s?\s+(?:was|were|is|are)\s+not\s+(?:used|enabled|installed|present|relied\s+on)\b/gi,
      ''
    );

/**
 * Primary-source non-web software exemptions (strictly separated by standard):
 * - Revised Section 508 (36 CFR Part 1194, E207.2 Exception 2 & E207.2.1; https://www.access-board.gov/ict/):
 *   Non-Web software is NOT required to conform to 4 WCAG 2.0 criteria: 2.4.1, 2.4.5, 3.2.3, 3.2.4.
 *   2.4.2 (Page Titled) and 3.1.1 (Language of Page) remain applicable via E207.2.1 word substitution
 *   ("Web page"/"page" -> "software").
 * - ETSI EN 301 549 V3.2.1 Clause 11 (non-web software, including native mobile apps; Clause 9 covers Web,
 *   Clause 10 covers non-web documents where 10.2.4.2 STILL applies):
 *   Clause 11 treats 6 WCAG counterparts as void/not applicable for non-web software: 2.4.1, 2.4.2, 2.4.5,
 *   3.1.2, 3.2.3, 3.2.4. 3.1.1 STILL applies (11.3.1.1).
 * - W3C WCAG2ICT 2.2 (https://www.w3.org/TR/wcag2ict-22/): Informative guidance (non-normative; notes 2.4.2
 *   software title guidance depends on platform support and distinguishes 508's 4 exemptions vs EN's 6).
 * - WCAG (Web) Edition: Applies to web content; no non-web software exemption applies.
 * - International (INT) Edition: Covers BOTH Section 508 and EN 301 549, so only their shared intersection
 *   (2.4.1, 2.4.5, 3.2.3, 3.2.4) is universally exempt for non-web software; 2.4.2 remains applicable under 508.
 */
export const SECTION_508_E207_2_NON_WEB_EXEMPT = new Set(['2.4.1', '2.4.5', '3.2.3', '3.2.4']);
export const EN_301_549_CH11_NON_WEB_NA = new Set(['2.4.1', '2.4.2', '2.4.5', '3.1.2', '3.2.3', '3.2.4']);

/**
 * Strict affirmative non-web SOFTWARE scope detector.
 * Rules:
 * 1. Conflicting web-content/hybrid signals or HTTP(S) scopeUrls ALWAYS block blanket software exemption
 *    (even if meta.productType === 'non-web-software').
 * 2. Negated/excluded software mentions ("no desktop client", "desktop client excluded") NEVER grant exemption.
 * 3. Criterion remarks NEVER establish product-wide software scope on their own (they can only veto via web signals).
 * 4. Non-web document-only scope ("PDF document", "electronic document") is NOT software (EN 10.2.4.2 still applies).
 * 5. Bare "desktop", "editor", "IDE", or "not a web application" alone NEVER grants software exemption.
 */
export function isExplicitNonWebSoftwareScope(meta = {}, remarks = '', rowScope = '') {
  const scopeLow = String(rowScope || '').trim().toLowerCase();
  if (scopeLow === 'web') return false;
  const explicitType = String(meta?.productType || '').trim().toLowerCase();
  if (explicitType === 'web' || explicitType === 'document' || explicitType === 'non-web-document') {
    return false;
  }
  if (explicitType === 'hybrid' && !/^(?:software|desktop|closed)/i.test(scopeLow)) {
    return false;
  }

  // 1. Check conflicting HTTP(S) scope URLs FIRST (unless row itself explicitly narrows scope to Software/Desktop)
  const hasWebScopeUrls =
    Array.isArray(meta?.scopeUrls) && meta.scopeUrls.some((u) => /^https?:\/\//i.test(String(u || '').trim()));
  if (hasWebScopeUrls && !/^(?:software|desktop|closed)/i.test(scopeLow)) return false;

  const metaText = `${meta?.productName || ''} ${meta?.productDescription || ''} ${meta?.notes || ''}`;
  const allText = `${metaText} ${remarks || ''}`;

  // Strip explicit negations of web scope ("not a web application", "no web content", "without web interface")
  const scrubWebNegations = (txt) =>
    txt.replace(
      /\b(?:not\s+(?:a\s+)?|no\s+|without\s+(?:any\s+)?)(?:web\s+app(?:lication)?|web[- ]based|web\s+content|web\s+interface|web\s+version|web\s+pages?|browser[- ]based|website)\b/gi,
      ''
    );

  if (!/^(?:software|desktop|closed)/i.test(scopeLow)) {
    const scrubbedAll = scrubWebNegations(allText);
    const hasWebSignal =
      /\b(web\s+app(?:lication)?|web[- ]based|web\s+editor|online\s+editor|browser[- ]based|browser\s+editor|browser\s+(?:ide|app(?:lication)?|version)|cloud\s+ide|web\s+ide|web\s+portal|web\s+client|web\s+interface|web\s+content|web\s+version|web\s+pages?|web\s*(?:and|\+|\/|&)\s*(?:desktop|native|mobile)|(?:desktop|native|mobile)\s*(?:and|\+|\/|&)\s*web|html\s+pages?|online\s+html|served\s+over\s+https?|saas|website)\b/i.test(
        scrubbedAll
      );
    if (hasWebSignal) return false;
  }

  // Exclude non-web document-only scope in metadata OR row remarks (EN 301 549 Clause 10 retains 10.2.4.2 Page Titled for documents)
  const hasDocumentSignal =
    /\b(pdf\s+document|pdf[- ]only|electronic\s+document|non[- ]web\s+document|word\s+document|epub\s+document)\b/i.test(allText);
  if (hasDocumentSignal) return false;

  // Reject if software component is explicitly negated or excluded from scope in metadata OR remarks
  const softwareNegOrExcluded =
    /\b(?:no|without|not|excluding|excludes?|does\s+not\s+include|out\s+of\s+scope(?:\s+for)?)\s+(?:a\s+|the\s+|any\s+|standalone\s+)?(?:non[- ]web\s+software|desktop\s+client|wpf\s+app(?:lication)?|(?:native\s+)?(?:windows|macos|linux|desktop|android|ios|mobile)\s+(?:desktop\s+)?app(?:lication)?)\b|\b(?:non[- ]web\s+software|desktop\s+client|wpf\s+app(?:lication)?|(?:native\s+)?(?:windows|macos|linux|desktop|android|ios|mobile)\s+(?:desktop\s+)?app(?:lication)?)\s+(?:is\s+|are\s+)?(?:excluded(?!\s+(?:under|by)\b)|out\s+of\s+scope|not\s+in\s+scope|not\s+included)\b/i;
  if (softwareNegOrExcluded.test(allText)) return false;

  if (/^(?:software|desktop|closed)/i.test(scopeLow)) return true;
  if (explicitType === 'non-web-software') return true;

  // Affirmative product-level non-web SOFTWARE identification only (never driven solely by remarks or "not a web application")
  return /\b(non[- ]web\s+software|only\s+the\s+sections?\s+for\s+software\s+conformance|desktop\s+client|native\s+(?:windows|macos|linux|desktop|android|ios|mobile)\s+app(?:lication)?|windows\s+desktop\s+(?:client|app(?:lication)?)|macos\s+desktop\s+(?:client|app(?:lication)?)|wpf\s+app(?:lication)?)\b/i.test(
    metaText
  );
}

export function isQualifyingAssistiveTech508(meta = {}) {
  const desc = `${meta?.productName || ''} ${meta?.productDescription || ''} ${meta?.notes || ''}`;
  const scrubbedNegs = desc.replace(
    /\b(?:not|no|neither|without|does\s+not|doesn't|do\s+not|never|fails?\s+to)\s+(?:an?\s+)?(?:assistive\s+technology|support(?:s|ing)?\s+(?:the\s+)?accessibility\s+services)\b/gi,
    ''
  );
  const isAt = /\bassistive\s+technology\b/i.test(scrubbedNegs);
  const supportsPlatform = /\bsupport(?:s|ing)?\s+(?:the\s+)?accessibility\s+services(?:\s+of\s+the\s+platform)?\b/i.test(scrubbedNegs);
  return isAt && supportsPlatform;
}

export function isNonWebExemptForEdition(criterionId, editionId, meta = {}, remarks = '', rowScope = '') {
  const ed = String(editionId || 'WCAG').trim().toUpperCase();
  if (ed === '508' && WCAG_ID_SET.has(criterionId) && isQualifyingAssistiveTech508(meta)) {
    return true;
  }
  if (!isExplicitNonWebSoftwareScope(meta, remarks, rowScope)) return false;
  if (ed === '508' || ed === 'INT') return SECTION_508_E207_2_NON_WEB_EXEMPT.has(criterionId);
  if (ed === 'EU') return EN_301_549_CH11_NON_WEB_NA.has(criterionId);
  return false;
}

export function parseAxeWcagTag(tag) {
  const m = /^wcag(\d)(\d)(\d{1,2})$/.exec(String(tag || '').toLowerCase());
  if (!m) return null;
  return `${m[1]}.${m[2]}.${m[3]}`;
}

export function extractAxeEvidence(rawInput) {
  const scans = Array.isArray(rawInput)
    ? rawInput
    : Array.isArray(rawInput?.scans)
      ? rawInput.scans
      : [rawInput];

  const byCriterion = new Map();
  const ensure = (id) => {
    if (!byCriterion.has(id)) {
      byCriterion.set(id, {
        violations: [],
        incomplete: [],
        passes: [],
        urls: new Set(),
      });
    }
    return byCriterion.get(id);
  };

  let totalViolations = 0;
  let totalIncomplete = 0;
  let totalPasses = 0;
  const scannedUrls = new Set();

  for (const scan of scans) {
    if (!scan || typeof scan !== 'object') continue;
    const url = scan.url || scan.testEnvironment?.url || 'Unknown route';
    scannedUrls.add(url);

    for (const bucketName of ['violations', 'incomplete', 'passes']) {
      const rules = Array.isArray(scan[bucketName]) ? scan[bucketName] : [];
      for (const rule of rules) {
        const tags = Array.isArray(rule.tags) ? rule.tags : [];
        const scIds = tags.map(parseAxeWcagTag).filter(Boolean);
        if (scIds.length === 0) continue;

        const nodes = Array.isArray(rule.nodes) ? rule.nodes : [];
        const targets = nodes
          .slice(0, 4)
          .map((n) => (Array.isArray(n.target) ? n.target.join(' > ') : String(n.target || '')))
          .filter(Boolean);

        const entry = {
          ruleId: rule.id,
          impact: rule.impact || 'moderate',
          help: rule.help || rule.description || rule.id,
          url,
          nodeCount: nodes.length || 1,
          sampleTargets: targets,
          failureSummary: nodes[0]?.failureSummary || '',
        };

        if (bucketName === 'violations') totalViolations += entry.nodeCount;
        if (bucketName === 'incomplete') totalIncomplete += entry.nodeCount;
        if (bucketName === 'passes') totalPasses += entry.nodeCount;

        for (const scId of scIds) {
          const b = ensure(scId);
          b[bucketName].push(entry);
          b.urls.add(url);
        }
      }
    }
  }

  return {
    scannedUrls: [...scannedUrls],
    scanCount: scans.length,
    totals: {
      violations: totalViolations,
      incomplete: totalIncomplete,
      passes: totalPasses,
    },
    byCriterion,
  };
}

/**
 * Build or merge an ACR draft from real axe-core JSON while strictly enforcing the
 * HONESTY GUARDRAIL: automated passes NEVER auto-stamp "Supports".
 */
export function buildDraftFromAxe(axeJson, baseMeta = {}, existingAcr = null) {
  const evidence = extractAxeEvidence(axeJson);
  const nowDate = new Date().toISOString().slice(0, 10);

  const draftEdition = String(baseMeta.edition || existingAcr?.meta?.edition || 'INT').trim().toUpperCase();
  let draftWcagVer = String(baseMeta.wcagVersion || existingAcr?.meta?.wcagVersion || '').trim();
  if (!draftWcagVer) {
    draftWcagVer = draftEdition === '508' ? '2.0' : draftEdition === 'EU' ? '2.1' : '2.2';
  } else if ((draftEdition === 'EU' || draftEdition === 'INT') && draftWcagVer === '2.0') {
    draftWcagVer = '2.1';
  }

  const meta = {
    productName: baseMeta.productName || existingAcr?.meta?.productName || 'Untitled Web Application',
    productVersion: baseMeta.productVersion || existingAcr?.meta?.productVersion || '1.0.0',
    reportDate: baseMeta.reportDate || existingAcr?.meta?.reportDate || nowDate,
    vendorName: baseMeta.vendorName || existingAcr?.meta?.vendorName || '',
    contactEmail: baseMeta.contactEmail || existingAcr?.meta?.contactEmail || '',
    productDescription:
      baseMeta.productDescription ||
      existingAcr?.meta?.productDescription ||
      'Web-based SaaS application evaluated across primary user workflows.',
    edition: draftEdition,
    wcagVersion: draftWcagVer,
    scopeUrls:
      baseMeta.scopeUrls ||
      existingAcr?.meta?.scopeUrls ||
      evidence.scannedUrls,
    evaluationMethods: existingAcr?.meta?.evaluationMethods || [
      `Automated DOM testing via axe-core across ${evidence.scannedUrls.length} route(s).`,
    ],
    assistiveTechMatrix: existingAcr?.meta?.assistiveTechMatrix || [],
    notes:
      existingAcr?.meta?.notes ||
      'Generated as an evidence-backed working draft. Criteria passing automated checks remain pending manual keyboard and screen-reader verification before publication.',
  };

  const existingEntries = new Map(
    (Array.isArray(existingAcr?.entries) ? existingAcr.entries : [])
      .filter((e) => e && e.criterionId)
      .map((e) => [String(e.criterionId).trim(), e])
  );

  const draftGroups = getCriteriaForEdition(meta.edition, { wcagVersion: meta.wcagVersion, excludeObsolete: false });
  const draftIds = new Set(draftGroups.flatMap((g) => g.criteria.map((c) => c.id)));
  const entries = [];

  for (const sc of WCAG_CRITERIA) {
    if (!draftIds.has(sc.id)) continue;
    const prev = existingEntries.get(sc.id);
    const ev = evidence.byCriterion.get(sc.id);

    if (sc.autoCoverage === 'obsolete') {
      entries.push({
        criterionId: sc.id,
        conformance: prev?.conformance || 'Supports',
        verificationState: 'not_applicable_obsolete',
        remarks:
          prev?.remarks ||
          'For WCAG 2.0 and 2.1, the September 2023 errata update indicates this criterion is always supported. Removed in WCAG 2.2.',
        remediation: prev?.remediation || null,
        autoEvidence: null,
        manualVerified: true,
      });
      continue;
    }

    const violationCount = ev ? ev.violations.reduce((a, v) => a + v.nodeCount, 0) : 0;
    const incompleteCount = ev ? ev.incomplete.reduce((a, v) => a + v.nodeCount, 0) : 0;
    const passCount = ev ? ev.passes.length : 0;

    const autoSummary = ev
      ? {
          violationRules: ev.violations.length,
          violationNodes: violationCount,
          incompleteRules: ev.incomplete.length,
          incompleteNodes: incompleteCount,
          passedRules: passCount,
          routes: [...ev.urls],
          findings: ev.violations.map((v) => ({
            ruleId: v.ruleId,
            impact: v.impact,
            help: v.help,
            url: v.url,
            nodeCount: v.nodeCount,
            sampleTargets: v.sampleTargets,
          })),
        }
      : null;

    if (prev) {
      entries.push({ ...prev, autoEvidence: autoSummary });
      continue;
    }

    if (violationCount > 0) {
      const topFindings = ev.violations
        .slice(0, 3)
        .map(
          (v) =>
            `${v.help} (${v.ruleId}, ${v.nodeCount} node${v.nodeCount > 1 ? 's' : ''} on ${v.url}${
              v.sampleTargets[0] ? ` at "${v.sampleTargets[0]}"` : ''
            })`
        )
        .join('; ');

      entries.push({
        criterionId: sc.id,
        conformance: violationCount >= 10 ? 'Does Not Support' : 'Partially Supports',
        verificationState: 'auto_violation',
        remarks: `Automated axe-core verification identified ${violationCount} defect(s): ${topFindings}. Manual verification and remediation required.`,
        remediation: { ticket: '', targetDate: '', workaround: '' },
        autoEvidence: autoSummary,
        manualVerified: false,
      });
    } else if (incompleteCount > 0) {
      entries.push({
        criterionId: sc.id,
        conformance: 'Needs Manual Review',
        verificationState: 'auto_incomplete',
        remarks: `Automated axe-core flagged ${incompleteCount} element(s) requiring human judgment (${ev.incomplete
          .map((i) => i.ruleId)
          .join(', ')}). ${sc.manualCheck}`,
        remediation: null,
        autoEvidence: autoSummary,
        manualVerified: false,
      });
    } else if (passCount > 0) {
      entries.push({
        criterionId: sc.id,
        conformance: 'Needs Manual Review',
        verificationState: 'auto_pass_pending_manual',
        remarks: `Automated axe-core passed ${passCount} rule(s) across ${ev.urls.size} route(s), which covers partial programmatic checks only. Pending manual check: ${sc.manualCheck}`,
        remediation: null,
        autoEvidence: autoSummary,
        manualVerified: false,
      });
    } else {
      entries.push({
        criterionId: sc.id,
        conformance: 'Needs Manual Review',
        verificationState: 'manual_only',
        remarks: `Not testable via automated DOM scans. Manual evaluation required: ${sc.manualCheck}`,
        remediation: null,
        autoEvidence: null,
        manualVerified: false,
      });
    }
  }

  for (const extra of [...SECTION_508_CHAPTER_3, ...SECTION_508_CHAPTER_6, ...EN301549_CHAPTER_12]) {
    if (!draftIds.has(extra.id)) continue;
    const prev = existingEntries.get(extra.id);
    if (prev) {
      entries.push(prev);
    } else {
      entries.push({
        criterionId: extra.id,
        conformance: 'Needs Manual Review',
        verificationState: 'manual_only',
        remarks: `Pending author assessment: ${extra.description}`,
        remediation: null,
        autoEvidence: null,
        manualVerified: false,
      });
    }
  }

  return {
    schemaVersion: 'veriacr/1.0',
    meta,
    entries,
    evidenceSummary: {
      importedAt: new Date().toISOString(),
      scannedUrls: evidence.scannedUrls,
      totals: evidence.totals,
    },
  };
}

/**
 * Deterministic Higher-Ed & State Procurement Red-Flag Linter.
 *
 * Hard Invariants:
 *  - Empty table, missing required edition criteria, conflicting duplicates, or any Critical finding
 *    MUST result in verdict === 'LIKELY REJECTED' and score <= 59 (empty table <= 15).
 *  - Any High finding (with 0 critical) MUST result in verdict === 'AT RISK — NEEDS REVISION' and score <= 84.
 *  - score === 100 and verdict === 'PROCUREMENT READY' ONLY when findings.length === 0 AND
 *    100% of required edition criteria are present, unique, valid, and evaluated.
 */
export function lintACR(acr, axeJson = null, referenceDateStr = null, options = {}) {
  const findings = [];
  const add = (ruleId, severity, title, detail, criterionId = null, fix = '') => {
    findings.push({ ruleId, severity, title, detail, criterionId, fix });
  };

  const validRoot = Boolean(acr && typeof acr === 'object');
  const meta = validRoot && acr.meta && typeof acr.meta === 'object' ? acr.meta : {};
  const rawEntries = validRoot && Array.isArray(acr.entries) ? acr.entries : null;
  const entries = rawEntries || [];

  // Resolve and validate active edition
  const requestedEdition = String(options.edition || meta.edition || 'WCAG').trim().toUpperCase();
  const editionValid = Boolean(EDITIONS[requestedEdition]);
  const editionId = editionValid ? requestedEdition : 'WCAG';
  if (!editionValid && meta.edition) {
    add(
      'RF-STRUCT',
      'high',
      `Unrecognized VPAT® Edition "${meta.edition}"`,
      `Edition must be one of: ${Object.keys(EDITIONS).join(', ')}. Defaulted structural checks to WCAG Edition.`,
      null,
      'Set meta.edition to WCAG, 508, EU, or INT.'
    );
  }

  const WCAG22_ONLY = new Set(['2.4.11', '2.5.7', '2.5.8', '3.2.6', '3.3.7', '3.3.8']);
  const WCAG21_ONLY = new Set(['1.3.4', '1.3.5', '1.4.10', '1.4.11', '1.4.12', '1.4.13', '2.1.4', '2.5.1', '2.5.2', '2.5.3', '2.5.4', '4.1.3']);
  const rawOptVer = String(options.wcagVersion || meta.wcagVersion || '').trim();
  const metaTextRaw = [
    meta.notes,
    meta.templateLabel,
    ...(Array.isArray(meta.standards) ? meta.standards : []),
    ...(Array.isArray(meta.evaluationMethods) ? meta.evaluationMethods : []),
  ].join(' ');
  const metaText = metaTextRaw.replace(
    /\b(?:not|no|excluding|excludes?|does\s+not\s+(?:include|cover|claim))\s+(?:[a-z]+\s+){0,2}WCAG\s*2\.2\b/gi,
    ''
  );
  const isPopRow = (e) => {
    const c = String(e?.conformance || '').trim();
    return Boolean(c && c !== 'Needs Manual Review');
  };
  const hasAny22Row = entries.some((e) => e && WCAG22_ONLY.has(String(e.criterionId ?? '').trim()) && isPopRow(e));
  const hasAny21Row = entries.some((e) => e && WCAG21_ONLY.has(String(e.criterionId ?? '').trim()) && isPopRow(e));

  let wcagVersion = 'unknown';
  if (rawOptVer === '2.0' || rawOptVer === '2.1' || rawOptVer === '2.2') {
    wcagVersion = rawOptVer;
  } else if (rawOptVer !== '' && rawOptVer !== 'unknown') {
    wcagVersion = 'unknown';
  } else if (rawOptVer === 'unknown') {
    if (hasAny22Row || /\bwcag\s*2\.2\b/i.test(metaText)) wcagVersion = '2.2';
    else if (/\bvpat[^\n]*2\.4\b|\bwcag\s*2\.1\b/i.test(metaText) || hasAny21Row) wcagVersion = '2.1';
    else if (/\bwcag\s*2\.0\b/i.test(metaText)) wcagVersion = '2.0';
    else wcagVersion = 'unknown';
  } else if (hasAny22Row || /\bwcag\s*2\.2\b|\b2\.5\.7\b|\b2\.4\.11\b|\b3\.3\.8\b/i.test(metaText)) {
    wcagVersion = '2.2';
  } else if (/\bvpat[^\n]*2\.4\b|\bwcag\s*2\.1\b/i.test(metaText) || (hasAny21Row && !/\bwcag\s*2\.2\b/i.test(metaText))) {
    wcagVersion = '2.1';
  } else if (/\bwcag\s*2\.0\b/i.test(metaText) && !/\bwcag\s*2\.[12]\b/i.test(metaText)) {
    wcagVersion = '2.0';
  }

  if (wcagVersion === 'unknown') {
    add(
      'RF-STRUCT',
      'high',
      'Undetermined WCAG Version (2.0 vs 2.1 vs 2.2)',
      'Could not reliably identify whether this ACR targets WCAG 2.0 (38 A/AA criteria), 2.1 (50 criteria), or 2.2 (55 active criteria). Standalone WCAG checks used provisional shared coverage (37 criteria); EU/INT checks apply the EN 301 549 2.1 AA floor and 508 checks apply the 2.0 AA floor.',
      null,
      'Declare the exact target WCAG version (2.0, 2.1, or 2.2) in Applicable Standards/Guidelines or report metadata.'
    );
  }

  const coversEn =
    editionId === 'EU' ||
    editionId === 'INT' ||
    /\bEN\s*301\s*549\b/i.test(metaTextRaw) ||
    entries.some((e) => /^12\./.test(String(e?.criterionId || '')));
  const claimsEarlierObligation =
    editionId === '508' || editionId === 'EU' || editionId === 'INT' || /\bwcag\s*2\.[01]\b/i.test(metaText);

  let effectiveWcagVer = wcagVersion;
  let excludeObsolete = wcagVersion === '2.2' && !claimsEarlierObligation;
  if (wcagVersion === 'unknown') {
    if (coversEn) {
      effectiveWcagVer = '2.1';
      excludeObsolete = false;
    } else if (editionId === '508') {
      effectiveWcagVer = '2.0';
      excludeObsolete = false;
    } else {
      effectiveWcagVer = '2.0';
      excludeObsolete = true;
    }
  } else if (coversEn && effectiveWcagVer === '2.0') {
    // EN 301 549 V3.2.1 Clause 9/10/11 incorporates WCAG 2.1 AA (50 criteria + Ch.12 = 55)
    effectiveWcagVer = '2.1';
  }

  const requiredGroups = getCriteriaForEdition(editionId, {
    wcagVersion:
      wcagVersion === 'unknown' && !coversEn && editionId !== '508' ? 'unknown' : effectiveWcagVer,
    excludeObsolete,
  });
  const requiredIds = requiredGroups.flatMap((g) => g.criteria.map((c) => c.id));
  const requiredSet = new Set(requiredIds);

  // --- STRUCTURAL INTEGRITY CHECKS (Empty, Malformed, Duplicate, Unknown, Missing) ---
  let isEmptyTable = false;
  if (!validRoot || !rawEntries || entries.length === 0) {
    isEmptyTable = true;
    add(
      'RF-STRUCT-EMPTY',
      'critical',
      'Empty Conformance Table (No Criteria Rows Found)',
      `This ACR contains 0 conformance entries (expected ${requiredIds.length} required criteria for ${editionId} Edition). An empty report is automatically rejected in procurement.`,
      null,
      `Populate all ${requiredIds.length} required criteria for the ${editionId} Edition before submission.`
    );
  }

  const groupedById = new Map();
  const invalidRowIndices = [];
  const unknownIds = [];
  const outOfSubsetIds = [];

  for (let idx = 0; idx < entries.length; idx++) {
    const row = entries[idx];
    if (!row || typeof row !== 'object') {
      invalidRowIndices.push(idx);
      continue;
    }
    const id = String(row.criterionId ?? '').trim();
    if (!id) {
      invalidRowIndices.push(idx);
      continue;
    }
    if (!ALL_CRITERIA_MAP.has(id)) {
      if (isRecognizedOutOfSubsetCriterionId(id)) {
        outOfSubsetIds.push(id);
      } else {
        unknownIds.push(id);
      }
      continue;
    }
    if (!groupedById.has(id)) groupedById.set(id, []);
    groupedById.get(id).push(row);
  }

  if (invalidRowIndices.length > 0) {
    add(
      'RF-STRUCT-INVALID',
      'high',
      `${invalidRowIndices.length} Malformed Row(s) Without Valid Criterion ID`,
      `Found ${invalidRowIndices.length} entry row(s) that are null, non-objects, or missing criterionId.`,
      null,
      'Remove malformed entries or assign valid WCAG / Section 508 / EN 301 549 criterion IDs.'
    );
  }

  if (unknownIds.length > 0) {
    const uniqUnknown = [...new Set(unknownIds)];
    add(
      'RF-STRUCT-UNKNOWN',
      'medium',
      `${uniqUnknown.length} Unrecognized Criterion ID(s)`,
      `Found criterion ID(s) not in the official VPAT® 2.5Rev catalog: ${uniqUnknown.slice(0, 10).join(', ')}${uniqUnknown.length > 10 ? '...' : ''}.`,
      uniqUnknown[0],
      'Verify criterion numbering against ITI VPAT® 2.5Rev (e.g., 1.1.1–4.1.3, 302.1–302.9, 602.2–603.3, 12.1.1–12.2.4).'
    );
  }

  // Duplicate detection (split-scope rows with distinct explicit .scope values are allowed; same-scope duplicates flagged)
  const duplicateIds = [];
  const conflictingDuplicateIds = [];
  for (const [id, rows] of groupedById.entries()) {
    if (rows.length > 1) {
      const explicitScopes = rows.map((r) => String(r.scope || '').trim().toLowerCase());
      const allHaveDistinctScopes =
        explicitScopes.every((s) => s.length > 0) && new Set(explicitScopes).size === rows.length;
      if (allHaveDistinctScopes) continue;
      duplicateIds.push(id);
      const distinctStatuses = [...new Set(rows.map((r) => String(r.conformance || '').trim()))];
      if (distinctStatuses.length > 1) {
        conflictingDuplicateIds.push(id);
        add(
          'RF-STRUCT-DUP',
          'critical',
          `Conflicting Duplicate Criterion ${id} (${rows.length} rows)`,
          `Criterion ${id} appears ${rows.length} times with contradictory conformance levels: ${distinctStatuses.map((s) => `"${s || '(blank)'}"`).join(' vs ')}.`,
          id,
          `Consolidate ${id} into a single authoritative row with one accurate conformance level.`
        );
      } else {
        add(
          'RF-STRUCT-DUP',
          'high',
          `Duplicate Criterion Row ${id} (${rows.length} copies)`,
          `Criterion ${id} appears ${rows.length} times in the table. Duplicate rows corrupt summary counts and look sloppy to procurement reviewers.`,
          id,
          `Remove duplicate copies of ${id} so every criterion appears exactly once.`
        );
      }
    }
  }

  // Also surface duplicates noted by importers if not already caught inline
  if (Array.isArray(acr?.importedFrom?.duplicates)) {
    for (const dup of acr.importedFrom.duplicates) {
      if (!duplicateIds.includes(dup.criterionId)) {
        duplicateIds.push(dup.criterionId);
        const sev = dup.conflicting ? 'critical' : 'high';
        if (dup.conflicting) conflictingDuplicateIds.push(dup.criterionId);
        add(
          'RF-STRUCT-DUP',
          sev,
          `${dup.conflicting ? 'Conflicting ' : ''}Duplicate Criterion ${dup.criterionId} in Source File`,
          `Source file contained ${dup.count} rows for ${dup.criterionId} (${dup.statuses.join(' vs ')}).`,
          dup.criterionId,
          `Deduplicate ${dup.criterionId} in your source document and verify the intended status.`
        );
      }
    }
  }

  // Missing required criteria check for active edition
  const missingIds = requiredIds.filter((id) => !groupedById.has(id));
  const presentRequiredCount = requiredIds.length - missingIds.length;
  if (!isEmptyTable && presentRequiredCount === 0) {
    isEmptyTable = true;
    add(
      'RF-STRUCT-EMPTY',
      'critical',
      'Zero Valid Edition Criteria Found',
      `None of the ${requiredIds.length} required criteria for ${editionId} Edition were found in entries.`,
      null,
      `Populate all ${requiredIds.length} required criteria for ${editionId} Edition.`
    );
  } else if (!isEmptyTable && missingIds.length > 0) {
    const sample = missingIds.slice(0, 12).join(', ');
    const more = missingIds.length > 12 ? ` (+${missingIds.length - 12} more)` : '';
    add(
      'RF-STRUCT-MISSING',
      'critical',
      `Incomplete Conformance Table: Missing ${missingIds.length} of ${requiredIds.length} Required Criteria (${editionId} Edition)`,
      `Required criteria omitted from this report: ${sample}${more}. Procurement teams reject VPATs with missing rows or deleted criteria.`,
      missingIds[0],
      `Add and evaluate all ${missingIds.length} missing required criteria for the ${editionId} Edition.`
    );
  }

  // Build unique recognized WCAG entries (strictly WCAG_ID_SET, excluding EN 301 549 12.x.x)
  const uniqueEntries = [...groupedById.values()].map((rows) => rows[0]);
  const wcagEntries = uniqueEntries.filter((e) => WCAG_ID_SET.has(String(e.criterionId).trim()));

  // Optional external axe-core cross-check & AT matrix pre-check (used by RF-01 & RF-05)
  const axeEvidence = axeJson ? extractAxeEvidence(axeJson) : null;
  const methodsText = [
    ...(Array.isArray(meta.evaluationMethods) ? meta.evaluationMethods : [String(meta.evaluationMethods || '')]),
    ...(Array.isArray(meta.assistiveTechMatrix) ? meta.assistiveTechMatrix : []),
  ].join(' ');
  const scrubbedMethodsForAt = SCRUB_AT_NEGATIONS(methodsText);
  const hasManualAT = ASSISTIVE_TECH_PATTERNS.some((rx) => rx.test(scrubbedMethodsForAt));
  const hasGenericManual = !hasManualAT && GENERIC_MANUAL_TESTING_PATTERNS.some((rx) => rx.test(scrubbedMethodsForAt));

  // --- RF-01: "100% Supports" Anomaly ---
  const activeWcag = wcagEntries.filter(
    (e) => e.criterionId !== '4.1.1' && e.conformance !== 'Not Applicable' && e.conformance !== 'Needs Manual Review' && String(e.conformance || '').trim() !== ''
  );
  const supportsCount = activeWcag.filter((e) => e.conformance === 'Supports').length;
  const supportsRatio = activeWcag.length > 0 ? supportsCount / activeWcag.length : 0;
  if (activeWcag.length >= 10 && supportsRatio >= 0.95) {
    const emptySupportsRemarks = activeWcag.filter(
      (e) => e.conformance === 'Supports' && (!e.remarks || String(e.remarks).trim().length < 15)
    ).length;
    if (emptySupportsRemarks > 0 || (!hasManualAT && !hasGenericManual)) {
      add(
        'RF-01',
        'critical',
        'Suspicious "All Supports" Claim (Too Good To Be True)',
        `${supportsCount}/${activeWcag.length} (${Math.round(
          supportsRatio * 100
        )}%) of applicable evaluated WCAG criteria are marked "Supports" (${emptySupportsRemarks} with blank/minimal remarks${hasManualAT ? '' : ', without manual AT testing matrix'}). Higher-ed and state procurement officers routinely reject near-100% "Supports" reports on complex web apps as unverified rubber-stamping.`,
        null,
        'Document realistic component-level scope and any minor known exceptions honestly, and include concrete testing observations in Remarks.'
      );
    } else if (supportsRatio >= 0.98) {
      add(
        'RF-01',
        'medium',
        `Advisory: ${Math.round(supportsRatio * 100)}% "Supports" Claims Draw Extra Buyer Scrutiny`,
        `${supportsCount}/${activeWcag.length} applicable WCAG criteria claim "Supports". Even with detailed remarks and a documented assistive-technology matrix, public procurement officers often request live verification or third-party audit notes when zero exceptions are listed.`,
        null,
        'Double-check whether minor known keyboard, focus, or contrast edge cases should be disclosed under Partially Supports.'
      );
    }
  }

  // Check excessive Not Applicable ratio excluding criteria legally exempt for non-web software
  const nonExemptNaPool = wcagEntries.filter((e) => {
    if (e.conformance !== 'Not Applicable') return true;
    const rem = String(e.remarks ?? '').trim();
    const effScope = String(e.scope || '').trim() || (/^Software\s*:/i.test(rem) ? 'Software' : '');
    return !isNonWebExemptForEdition(e.criterionId, editionId, meta, rem, effScope);
  });
  const naWcagCount = nonExemptNaPool.filter((e) => e.conformance === 'Not Applicable').length;
  if (nonExemptNaPool.length >= 10 && naWcagCount / nonExemptNaPool.length > 0.4) {
    add(
      'RF-04',
      'high',
      `Excessive "Not Applicable" Claims (${naWcagCount}/${nonExemptNaPool.length} Applicable WCAG Criteria)`,
      `${Math.round((naWcagCount / nonExemptNaPool.length) * 100)}% of non-exempt WCAG criteria are marked "Not Applicable". Overusing N/A triggers buyer scrutiny and suggests incomplete evaluation.`,
      null,
      'Verify each N/A row genuinely does not exist in your product and provide specific justification.'
    );
  }

  // Check if majority of Supports rows have blank remarks
  const nonObsoleteSupports = activeWcag.filter((e) => e.conformance === 'Supports');
  const blankSupportsCount = nonObsoleteSupports.filter((e) => String(e.remarks || '').trim().length < 10).length;
  if (nonObsoleteSupports.length >= 10 && blankSupportsCount / nonObsoleteSupports.length > 0.5) {
    add(
      'RF-02',
      'high',
      `Blank Remarks on ${blankSupportsCount}/${nonObsoleteSupports.length} "Supports" Criteria`,
      'Over half of your "Supports" claims contain blank or minimal remarks. Procurement reviewers expect brief evidence context rather than empty cells.',
      null,
      'Add concise verification notes describing how key screens/components satisfy each criterion.'
    );
  }

  // --- Row-level checks across ALL valid rows (including duplicates so bad duplicate rows can't hide) ---
  let blankOrBoilerplateCount = 0;
  let nonStandardTermCount = 0;
  let unverifiedDraftCount = 0;
  let missingRoadmapCount = 0;
  const coreNaViolations = [];
  const contradictionItems = [];
  const overlayMentions = [];

  const notesStr = String(meta.notes || '');
  const hasDisclosedTermChange = (term) => {
    if (!term || !notesStr) return false;
    if (!/\b(?:terms?|deviat|defined\s+(?:as|in)|equivalent\s+to|replaces?)\b/i.test(notesStr)) return false;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(notesStr);
  };

  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    const id = String(e.criterionId ?? '').trim();
    if (!id) continue;

    const conf = String(e.conformance ?? '').trim();
    const remarks = String(e.remarks ?? '').trim();

    if (!ALL_CRITERIA_MAP.has(id)) {
      if (isRecognizedOutOfSubsetCriterionId(id) && conf && conf !== 'Needs Manual Review') {
        const subScopeRatings = Array.isArray(e.scopeRatings) ? e.scopeRatings : [];
        const hasScopedNotEval =
          !RECOGNIZED_WCAG_AAA_IDS.has(id) &&
          subScopeRatings.some((sr) => String(sr?.conformance || '').trim() === 'Not Evaluated');
        const isValidTerm =
          isOfficialCrossReferenceTerm(conf, id) ||
          isHeadingPlaceholderTerm(conf) ||
          OFFICIAL_CONFORMANCE_LEVELS.includes(conf) ||
          hasDisclosedTermChange(conf);
        if (!isValidTerm) {
          nonStandardTermCount++;
          add(
            'RF-03',
            'critical',
            `Non-Standard Conformance Term on ${id}`,
            `Found "${conf}". ITI VPAT® 2.5Rev defines standard conformance terms (${OFFICIAL_CONFORMANCE_LEVELS.join(', ')}) and expects any alternate terms to be explicitly explained in Notes.`,
            id,
            'Replace with a standard ITI conformance term or explicitly define this custom term in Notes.'
          );
        } else if ((conf === 'Not Evaluated' && !RECOGNIZED_WCAG_AAA_IDS.has(id)) || hasScopedNotEval) {
          nonStandardTermCount++;
          add(
            'RF-03',
            'critical',
            `Improper "Not Evaluated" on Required Criterion ${id}`,
            `"Not Evaluated" is ONLY permitted for WCAG Level AAA criteria under ITI VPAT® 2.5Rev instructions (not ${id}).`,
            id,
            'Evaluate this criterion and assign Supports, Partially Supports, Does Not Support, or Not Applicable.'
          );
        }
      }
      continue;
    }

    const sc = ALL_CRITERIA_MAP.get(id);
    const level = sc?.level || '';
    const isObsoleteRow = id === '4.1.1' && wcagVersion === '2.2';
    const isInEditionScope = requiredSet.has(id);

    const scopeRatings = Array.isArray(e.scopeRatings) ? e.scopeRatings : [];
    const invalidScopedTerms = [];
    let hasImproperScopedNotEval = false;
    for (const sr of scopeRatings) {
      const sConf = String(sr?.conformance || '').trim();
      if (!sConf || sConf === 'Needs Manual Review') continue;
      if (sConf === 'Not Evaluated' && level !== 'AAA') {
        hasImproperScopedNotEval = true;
      } else if (!isOfficialCrossReferenceTerm(sConf, id) && !OFFICIAL_CONFORMANCE_LEVELS.includes(sConf) && !hasDisclosedTermChange(sConf)) {
        invalidScopedTerms.push(`${sr.scope}: "${sConf}"`);
      }
    }

    if (conf === 'Needs Manual Review' || conf === '') {
      if (!isObsoleteRow && isInEditionScope) unverifiedDraftCount++;
      if (hasImproperScopedNotEval) {
        nonStandardTermCount++;
        add(
          'RF-03',
          'critical',
          `Improper "Not Evaluated" on Required Criterion ${id}`,
          `"Not Evaluated" is ONLY permitted for WCAG Level AAA criteria under ITI VPAT® 2.5Rev instructions (not ${level ? `WCAG Level ${level}` : 'Section 508 / EN 301 549'}).`,
          id,
          'Evaluate this criterion and assign Supports, Partially Supports, Does Not Support, or Not Applicable.'
        );
      }
      continue;
    }

    const isCrossRef = isOfficialCrossReferenceTerm(conf, id);

    // RF-03: Official ITI VPAT 2.5Rev Conformance Terminology (allowing official cross-references on 501/504.2/602.3/11.8.2/12.1.2/12.2.4 & Notes disclosures)
    if (!isCrossRef && !OFFICIAL_CONFORMANCE_LEVELS.includes(conf) && !hasDisclosedTermChange(conf)) {
      nonStandardTermCount++;
      add(
        'RF-03',
        'critical',
        `Non-Standard Conformance Term on ${id}`,
        `Found "${conf}". ITI VPAT® 2.5Rev defines standard conformance terms (${OFFICIAL_CONFORMANCE_LEVELS.join(', ')}, plus official cross-references such as "See WCAG 2.x section") and expects any alternate terms to be explicitly explained in the report Notes.`,
        id,
        'Replace with a standard ITI conformance term or explicitly define this custom term in the report Notes.'
      );
    } else if (invalidScopedTerms.length > 0) {
      nonStandardTermCount++;
      add(
        'RF-03',
        'critical',
        `Non-Standard Scoped Conformance Term on ${id}`,
        `Found undisclosed term(s) in scoped rating (${invalidScopedTerms.join(', ')}). ITI VPAT® 2.5Rev defines standard terms (${OFFICIAL_CONFORMANCE_LEVELS.join(', ')}) and expects any alternate terms to be disclosed in Notes.`,
        id,
        'Replace scoped conformance terms with standard ITI terms or disclose them in Notes.'
      );
    } else if ((conf === 'Not Evaluated' && level !== 'AAA') || hasImproperScopedNotEval) {
      nonStandardTermCount++;
      add(
        'RF-03',
        'critical',
        `Improper "Not Evaluated" on Required Criterion ${id}`,
        `"Not Evaluated" is ONLY permitted for WCAG Level AAA criteria under ITI VPAT® 2.5Rev instructions (not ${level ? `WCAG Level ${level}` : 'Section 508 / EN 301 549'}).`,
        id,
        'Evaluate this criterion and assign Supports, Partially Supports, Does Not Support, or Not Applicable.'
      );
    }

    // RF-02: Blank or Boilerplate Remarks
    const isDefect = conf === 'Partially Supports' || conf === 'Does Not Support';
    const isNA = conf === 'Not Applicable';
    const isBoilerplate = BOILERPLATE_REMARKS.some((rx) => rx.test(remarks));
    if (!isObsoleteRow && !isCrossRef && ((isDefect && (remarks.length < 25 || isBoilerplate)) || (isNA && (remarks.length < 12 || isBoilerplate)))) {
      blankOrBoilerplateCount++;
      add(
        'RF-02',
        'high',
        `Missing or Vague Remarks on ${id} (${conf})`,
        remarks
          ? `Remark "${remarks}" is too vague/boilerplate for procurement review.`
          : 'Remarks column is blank. Procurement requires specific failing components and user impact.',
        id,
        'Name the exact screen/component affected, describe the barrier to assistive tech users, and state any workaround.'
      );
    }

    // RF-04: Procurement Risk Heuristic for "Not Applicable" on Core Criteria (edition-specific & per-scope checked)
    const rowScope = String(e.scope || '').trim() || (/^Software\s*:/i.test(remarks) ? 'Software' : '');
    const hasWebNaScope = scopeRatings.some(
      (sr) => /^web\b/i.test(String(sr?.scope || '')) && String(sr?.conformance || '') === 'Not Applicable'
    );
    const naScopeRatings = scopeRatings.filter((sr) => String(sr?.conformance || '') === 'Not Applicable');
    const rowConfExempt =
      naScopeRatings.length > 0 && !rowScope
        ? naScopeRatings.every((sr) => isNonWebExemptForEdition(id, editionId, meta, remarks, String(sr.scope || '')))
        : isNonWebExemptForEdition(id, editionId, meta, remarks, rowScope);
    const shouldFlagNa =
      !isObsoleteRow &&
      CORE_WEB_CRITERIA.has(id) &&
      ((conf === 'Not Applicable' && !rowConfExempt) ||
        (hasWebNaScope && !isNonWebExemptForEdition(id, editionId, meta, remarks, 'Web')));
    if (shouldFlagNa) {
      coreNaViolations.push(id);
      let scopeNote = '';
      if (editionId === '508') {
        scopeNote =
          'Under Revised Section 508 E207.2 Exception 2, non-web software is exempt only from 2.4.1, 2.4.5, 3.2.3, and 3.2.4; 2.4.2 and 3.1.1 remain applicable via E207.2.1 word substitution (W3C WCAG2ICT provides informative guidance).';
      } else if (editionId === 'EU') {
        scopeNote =
          'Under ETSI EN 301 549, Clause 9 (Web) and Clause 10 (Non-Web Documents) retain 2.4.2, while Clause 11 (Non-Web Software) marks 2.4.1, 2.4.2, 2.4.5, 3.1.2, 3.2.3, and 3.2.4 void—3.1.1 still applies to software.';
      } else if (editionId === 'INT') {
        scopeNote =
          'INT covers both Revised Section 508 (E207.2 Exception 2 exempts only 2.4.1, 2.4.5, 3.2.3, 3.2.4 for non-web software; E207.2.1 retains 2.4.2 and 3.1.1) and EN 301 549 (Clause 11 excludes 2.4.2 and 3.1.2 for non-web software).';
      } else {
        scopeNote =
          'WCAG Edition evaluates web content, where core criteria such as 2.4.2 and 3.1.1 generally apply (W3C WCAG2ICT is informative guidance for non-web ICT, not a web exemption).';
      }
      add(
        'RF-04',
        'high',
        `Procurement Review Risk: "Not Applicable" on Core Criterion ${id}`,
        `Heuristic check: ${id} (${sc?.name || ''}) commonly applies to interactive products, so marking it N/A requires clear component/scope justification. ${scopeNote}`,
        id,
        'Verify applicability under your declared edition and product surfaces (Web, Non-Web Document, or Non-Web Software) and explain why the criterion is not relevant, or evaluate it directly.'
      );
    }

    // RF-06: Accessibility Overlay Reliance Check (procurement risk heuristic — skips explicit negative mentions)
    const overlayText = SCRUB_OVERLAY_NEGATIONS(remarks);
    for (const rx of OVERLAY_PATTERNS) {
      if (rx.test(overlayText)) {
        overlayMentions.push(id);
        add(
          'RF-06',
          'critical',
          `Procurement Risk: Accessibility Overlay Reference in ${id}`,
          `Remarks reference a third-party overlay/widget ("${overlayText.match(rx)?.[0]}"). Many institutional procurement reviewers treat reliance on overlay widgets as insufficient evidence of underlying WCAG conformance.`,
          id,
          'Verify conformance natively in the underlying DOM/code rather than relying on an overlay widget, or clarify if the overlay is explicitly not used.'
        );
        break;
      }
    }

    // RF-08: Automated Evidence Contradiction Check (skip obsolete/errata 4.1.1 Parsing)
    const liveEv = axeEvidence?.byCriterion.get(id);
    const openAutoNodes =
      (liveEv ? liveEv.violations.reduce((a, v) => a + v.nodeCount, 0) : 0) ||
      (e.autoEvidence?.violationNodes || 0);
    if (id !== '4.1.1' && openAutoNodes > 0 && conf === 'Supports') {
      contradictionItems.push(id);
      add(
        'RF-08',
        'critical',
        `Evidence Contradiction on ${id}`,
        `Criterion is marked "Supports", but imported axe-core test evidence reports ${openAutoNodes} open violation(s) on this criterion.`,
        id,
        'Downgrade to "Partially Supports" / "Does Not Support" with remediation target, OR fix the bug and import a clean axe-core scan.'
      );
    }

    // RF-09: Missing Remediation Roadmap for Partially/Does Not Support (exclude obsolete 4.1.1 Parsing)
    if (id !== '4.1.1' && (conf === 'Partially Supports' || conf === 'Does Not Support')) {
      const rem = e.remediation || {};
      const hasDate = Boolean(
        (rem.targetDate && String(rem.targetDate).trim()) ||
          /\b(202\d[-/Q]\d|q[1-4]\s+202\d|v\d+\.\d+|planned\s+for|scheduled\s+for|next\s+release|next\s+quarter)\b/i.test(remarks)
      );
      const hasWorkaroundOrTicket = Boolean(
        (rem.workaround && String(rem.workaround).trim()) ||
          (rem.ticket && String(rem.ticket).trim()) ||
          /\b(workaround|alternative|keyboard\s+method|ticket|jira|[A-Z]{2,8}-\d{2,6})\b/i.test(remarks)
      );
      if (!hasDate || !hasWorkaroundOrTicket) {
        missingRoadmapCount++;
        add(
          'RF-09',
          'medium',
          `Procurement Readiness Advisory: Missing Remediation Plan on ${id} (${conf})`,
          `Advisory check: no target remediation date and/or workaround/tracking ticket was found in Remarks. While not mandated by WCAG or ADA Title II regulations directly, many enterprise and public-sector buyers request an actionable timeline or workaround for known gaps.`,
          id,
          'Consider adding an estimated target date (e.g., 2027-Q1 / v3.5) and a user workaround or tracking reference if your buyers request a remediation roadmap.'
        );
      }
    }
  }

  if (unverifiedDraftCount > 0) {
    add(
      'RF-DRAFT',
      'high',
      `${unverifiedDraftCount} Criterion(ia) Still Pending Manual Verification`,
      `Your ACR is still an incomplete draft with ${unverifiedDraftCount} item(s) marked "Needs Manual Review" or blank. Complete manual keyboard/screen-reader evaluation before sending to procurement.`,
      null,
      'Work through the Guided Manual Checklist for each pending criterion and record concrete observations.'
    );
  }

  // --- RF-05: Automated-Only / Missing Assistive Tech Matrix ---
  if (!methodsText.trim()) {
    add(
      'RF-05',
      'critical',
      'Missing Evaluation Methods Section',
      'Evaluation Methods Used is completely blank. Buyers cannot verify how accessibility was tested.',
      null,
      'List exact browsers, OS versions, automated tools (e.g., axe-core), and manual assistive technologies (e.g., NVDA 2025 + Chrome, VoiceOver + Safari, keyboard-only).'
    );
  } else if (!hasManualAT && hasGenericManual) {
    add(
      'RF-05',
      'medium',
      'Advisory: Manual Testing Cited Without Named Assistive Technology Matrix',
      `Evaluation methods ("${methodsText.slice(0, 140)}") mention manual or assistive-technology testing, but do not list specific screen readers, browsers, or OS versions. Institutional buyers often request named AT pairings.`,
      null,
      'List exact manual testing environments (e.g., NVDA + Chrome on Windows, VoiceOver + Safari on macOS, keyboard-only) in Evaluation Methods Used.'
    );
  } else if (!hasManualAT) {
    const hasAutomatedToolMention = /\b(axe(?:-core)?|wave|lighthouse|pa11y|tenon|siteimprove|equalweb|accessibe|userway|automated(?:\s+scan|\s+testing)?|accessibility\s+scanner)\b/i.test(
      methodsText
    );
    add(
      'RF-05',
      hasAutomatedToolMention ? 'critical' : 'high',
      hasAutomatedToolMention
        ? 'Automated-Only Testing Detected (No Screen Reader / Keyboard Matrix)'
        : 'Missing Named Assistive Technology & Keyboard Verification Details',
      hasAutomatedToolMention
        ? `Evaluation methods ("${methodsText.slice(0, 140)}") reference automated scanning without documenting manual assistive-technology testing (NVDA, JAWS, VoiceOver, keyboard-only). Automated scans catch only ~30–40% of WCAG issues.`
        : `Evaluation methods ("${methodsText.slice(0, 140)}") do not document specific manual testing environments or assistive technologies (e.g., NVDA, JAWS, VoiceOver, TalkBack, keyboard-only). Institutional buyers typically require named AT/browser/OS verification details.`,
      null,
      'Perform manual keyboard + screen-reader testing on core user flows and document exact OS/browser/AT versions in Evaluation Methods.'
    );
  }

  const overlayMethodsText = SCRUB_OVERLAY_NEGATIONS(methodsText);
  for (const rx of OVERLAY_PATTERNS) {
    if (rx.test(overlayMethodsText)) {
      add(
        'RF-06',
        'critical',
        'Procurement Risk: Accessibility Overlay Referenced in Evaluation Methods',
        `Evaluation methods cite an overlay/widget ("${overlayMethodsText.match(rx)?.[0]}"). Institutional procurement reviewers commonly treat reliance on overlay widgets as insufficient evidence of underlying WCAG conformance.`,
        null,
        'Remove reliance on overlay widgets and test native product DOM.'
      );
      break;
    }
  }

  // --- RF-07: Missing Product Version, Invalid/Stale/Future Report Date ---
  const refDate = referenceDateStr ? new Date(referenceDateStr) : new Date();
  if (!meta.productVersion || !String(meta.productVersion).trim()) {
    add(
      'RF-07',
      'high',
      'Missing Exact Product Version',
      'No product version specified. Procurement requires the ACR to match the exact version/release being purchased.',
      null,
      'Specify exact release version (e.g., v3.4.0 or Cloud Release 2026.12).'
    );
  }
  if (!meta.reportDate || Number.isNaN(Date.parse(meta.reportDate))) {
    add(
      'RF-07',
      'high',
      'Missing or Invalid Report Date',
      'Report Date is absent or unparseable.',
      null,
      'Set an ISO date (YYYY-MM-DD) reflecting the most recent audit.'
    );
  } else {
    const ageDays = Math.floor((refDate - new Date(meta.reportDate)) / (1000 * 60 * 60 * 24));
    if (ageDays > 365) {
      add(
        'RF-07',
        'high',
        `Stale Report Date (${ageDays} days old)`,
        `Report date ${meta.reportDate} is over 12 months old. Higher-ed and enterprise procurement teams routinely reject ACRs older than 1 year.`,
        null,
        'Re-run verification on your current release and update the report date and version diff.'
      );
    } else if (ageDays < -1) {
      add(
        'RF-07',
        'high',
        `Future Report Date (${meta.reportDate})`,
        `Report date ${meta.reportDate} is in the future relative to evaluation date ${refDate.toISOString().slice(0, 10)}.`,
        null,
        'Correct the report date to the actual date testing was completed.'
      );
    }
  }

  // --- RF-10: Missing Product Name, Vendor, or Contact Email ---
  if (!meta.productName || !String(meta.productName).trim()) {
    add(
      'RF-10',
      'high',
      'Missing Product Name',
      'No product name specified in report metadata.',
      null,
      'Provide the exact commercial product name being evaluated.'
    );
  }
  if (!meta.contactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(meta.contactEmail).trim())) {
    add(
      'RF-10',
      'medium',
      'Missing Valid Accessibility Contact Email',
      'No valid accessibility contact email listed for procurement follow-ups or accommodation requests.',
      null,
      'Provide a dedicated address such as accessibility@yourcompany.com.'
    );
  }
  if (!meta.vendorName || !String(meta.vendorName).trim()) {
    add(
      'RF-10',
      'medium',
      'Missing Vendor / Organization Name',
      'Vendor legal or product organization name is blank.',
      null,
      'Fill in your company or organization name.'
    );
  }

  // --- Scoring Model with Strict Mathematical Invariants ---
  const weights = { critical: 18, high: 8, medium: 3 };
  const perRuleCount = new Map();
  let deduction = 0;
  for (const f of findings) {
    const c = (perRuleCount.get(f.ruleId) || 0) + 1;
    perRuleCount.set(f.ruleId, c);
    if (c <= 4) {
      deduction += weights[f.severity] || 4;
    } else if (c <= 10) {
      deduction += 1;
    }
  }

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const highCount = findings.filter((f) => f.severity === 'high').length;
  const mediumCount = findings.filter((f) => f.severity === 'medium').length;

  let score = Math.max(0, Math.min(100, 100 - deduction));
  if (isEmptyTable) {
    score = Math.min(score, 15);
  } else if (criticalCount > 0) {
    score = Math.min(score, 59);
  } else if (highCount > 0) {
    score = Math.min(score, 84);
  } else if (mediumCount > 0) {
    score = Math.min(score, 94);
  }

  let verdict = 'PROCUREMENT READY';
  if (isEmptyTable || criticalCount > 0 || score < 60) {
    verdict = 'LIKELY REJECTED';
  } else if (highCount > 0 || score < 85) {
    verdict = 'AT RISK — NEEDS REVISION';
  }

  return {
    score,
    verdict,
    edition: editionId,
    wcagVersion,
    counts: {
      total: findings.length,
      critical: criticalCount,
      high: highCount,
      medium: mediumCount,
    },
    stats: {
      requiredTotal: requiredIds.length,
      presentRequired: presentRequiredCount,
      missingCount: missingIds.length,
      missingIds,
      duplicateIds,
      conflictingDuplicateIds,
      unknownIds: [...new Set(unknownIds)],
      outOfSubsetIds: [...new Set(outOfSubsetIds)],
      wcagTotal: wcagEntries.length,
      supports: wcagEntries.filter((e) => e.conformance === 'Supports').length,
      partiallySupports: wcagEntries.filter((e) => e.conformance === 'Partially Supports').length,
      doesNotSupport: wcagEntries.filter((e) => e.conformance === 'Does Not Support').length,
      notApplicable: wcagEntries.filter((e) => e.conformance === 'Not Applicable').length,
      pendingReview: unverifiedDraftCount,
      blankOrBoilerplateCount,
      nonStandardTermCount,
      missingRoadmapCount,
      contradictionItems,
      coreNaViolations,
      overlayMentions,
    },
    findings,
  };
}

/**
 * Compare two ACR versions (e.g., v3.3 -> v3.4) to produce a complete release-to-release audit diff.
 * Guarantees set-partition completeness: every criterion in old \ new is reported in `removed`,
 * every criterion in new \ old is reported in `added`, and duplicates in either snapshot are surfaced.
 */
export function diffACRs(oldAcr, newAcr) {
  const rank = {
    'Does Not Support': 0,
    'Needs Manual Review': 1,
    'Not Evaluated': 1,
    'Partially Supports': 2,
    Supports: 3,
    'Not Applicable': 3,
  };

  const indexEntries = (acr) => {
    const map = new Map();
    const dupIds = new Set();
    const list = Array.isArray(acr?.entries) ? acr.entries : [];
    for (const e of list) {
      if (!e || typeof e !== 'object') continue;
      const id = String(e.criterionId ?? '').trim();
      if (!id) continue;
      if (map.has(id)) dupIds.add(id);
      else map.set(id, e);
    }
    return { map, dupIds: [...dupIds] };
  };

  const oldIdx = indexEntries(oldAcr);
  const newIdx = indexEntries(newAcr);
  const allIds = [...new Set([...oldIdx.map.keys(), ...newIdx.map.keys()])];

  const improved = [];
  const regressed = [];
  const removed = [];
  const added = [];
  const remarksUpdated = [];
  let unchanged = 0;

  const remFingerprint = (e) =>
    JSON.stringify({
      d: String(e?.remediation?.targetDate || '').trim(),
      t: String(e?.remediation?.ticket || '').trim(),
      w: String(e?.remediation?.workaround || '').trim(),
    });

  for (const id of allIds) {
    const a = oldIdx.map.get(id);
    const b = newIdx.map.get(id);
    const sc = ALL_CRITERIA_MAP.get(id);
    const label = sc ? `${id} ${sc.name}` : id;

    if (a && !b) {
      removed.push({
        criterionId: id,
        label,
        from: a.conformance || '',
        to: '(Removed)',
        oldRemarks: a.remarks || '',
        newRemarks: '',
      });
      continue;
    }

    if (!a && b) {
      added.push({
        criterionId: id,
        label,
        from: '(Not Present)',
        to: b.conformance || '',
        oldRemarks: '',
        newRemarks: b.remarks || '',
      });
      continue;
    }

    const ca = String(a.conformance || '').trim();
    const cb = String(b.conformance || '').trim();

    if (ca !== cb) {
      const ra = Object.prototype.hasOwnProperty.call(rank, ca) ? rank[ca] : -1;
      const rb = Object.prototype.hasOwnProperty.call(rank, cb) ? rank[cb] : -1;
      const item = {
        criterionId: id,
        label,
        from: ca,
        to: cb,
        oldRemarks: a.remarks || '',
        newRemarks: b.remarks || '',
      };
      if (rb > ra) improved.push(item);
      else if (rb < ra) regressed.push(item);
      else remarksUpdated.push(item);
    } else if (
      String(a.remarks || '').trim() !== String(b.remarks || '').trim() ||
      remFingerprint(a) !== remFingerprint(b)
    ) {
      remarksUpdated.push({
        criterionId: id,
        label,
        from: ca,
        to: cb,
        oldRemarks: a.remarks || '',
        newRemarks: b.remarks || '',
      });
    } else {
      unchanged++;
    }
  }

  return {
    fromVersion: oldAcr?.meta?.productVersion || 'previous',
    toVersion: newAcr?.meta?.productVersion || 'current',
    fromDate: oldAcr?.meta?.reportDate || '',
    toDate: newAcr?.meta?.reportDate || '',
    summary: {
      improved: improved.length,
      regressed: regressed.length,
      removed: removed.length,
      added: added.length,
      remarksUpdated: remarksUpdated.length,
      unchanged,
    },
    duplicates: {
      old: oldIdx.dupIds,
      new: newIdx.dupIds,
    },
    improved,
    regressed,
    removed,
    added,
    remarksUpdated,
  };
}
