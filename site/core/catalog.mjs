/**
 * VeriACR — Official ITI VPAT® 2.5Rev Criteria Catalog
 * Covers all 56 WCAG 2.0 / 2.1 / 2.2 Level A & AA Success Criteria,
 * Revised Section 508 (Chapters 3 & 6), and EN 301 549 (Chapter 12).
 *
 * Notice: "VPAT®" and "Voluntary Product Accessibility Template®" are registered
 * service marks of the Information Technology Industry Council (ITI).
 */

export const OFFICIAL_CONFORMANCE_LEVELS = [
  'Supports',
  'Partially Supports',
  'Does Not Support',
  'Not Applicable',
  'Not Evaluated',
];

// Official ITI VPAT 2.5Rev pre-filled cross-reference entries in Support Documentation, Software, Hardware & EN 301 549 chapters
export const OFFICIAL_CROSS_REFERENCE_CRITERIA = new Set([
  '412.5',
  '501',
  '501.1',
  '504.2',
  '5.1.2.1',
  '5.1.2.2',
  '5.1.3.1',
  '5.1.6.1',
  '10.1.1.1',
  '11.8.2',
  '602.3',
  '12.1.2',
  '12.2.4',
]);
export const OFFICIAL_CROSS_REFERENCE_PATTERN =
  /^See\s+WCAG\s+2\.(?:0|1|2|x)(?:\s+section)?(?:\s*\([^)]+\))?\.?$|^See\s+WCAG\s+2\.(?:0|1|2|x)\s+section\b|^See\s+5\.(?:2|1\.3(?:\.1)?)\s+through\s+(?:13|5\.1\.6|5\.1\.3\.16)\.?$|^Reserved\s+for\s+future\.?$/i;
export const HEADING_PLACEHOLDER_PATTERN = /^Heading\s+cell\s*[–—-]\s*no\s+response\s+required\.?$/i;

export function isOfficialCrossReferenceTerm(conformance, criterionId = '') {
  const id = String(criterionId || '').trim();
  const conf = String(conformance || '').replace(/\s+/g, ' ').trim();
  if (!conf || !OFFICIAL_CROSS_REFERENCE_PATTERN.test(conf)) return false;
  if (/^Reserved\s+for\s+future\.?$/i.test(conf)) return id === '412.5';
  if (/^See\s+5\./i.test(conf)) return /^5\.1\./.test(id);
  return !id || OFFICIAL_CROSS_REFERENCE_CRITERIA.has(id) || /^(?:5\.1\.3\.|10\.|11\.)/.test(id);
}

export function isHeadingPlaceholderTerm(conformance) {
  const conf = String(conformance || '').replace(/\s+/g, ' ').trim();
  return Boolean(conf && HEADING_PLACEHOLDER_PATTERN.test(conf));
}

export const RECOGNIZED_WCAG_AAA_IDS = new Set([
  '1.2.6', '1.2.7', '1.2.8', '1.2.9', '1.3.6', '1.4.6', '1.4.7', '1.4.8', '1.4.9',
  '2.1.3', '2.2.3', '2.2.4', '2.2.5', '2.2.6', '2.3.2', '2.3.3', '2.4.8', '2.4.9', '2.4.10', '2.4.12', '2.4.13',
  '2.5.5', '2.5.6', '3.1.3', '3.1.4', '3.1.5', '3.1.6', '3.2.5', '3.3.5', '3.3.6', '3.3.9',
]);

// WCAG 2.0/2.1 criteria valid inside EN 301 549 V3.2.1 Clause 9 / 10 / 11 (excludes WCAG 2.2-only criteria)
const EN_V321_WCAG21_TAILS = new Set([
  '1.1.1', '1.2.1', '1.2.2', '1.2.3', '1.2.4', '1.2.5', '1.3.1', '1.3.2', '1.3.3', '1.3.4', '1.3.5',
  '1.4.1', '1.4.2', '1.4.3', '1.4.4', '1.4.5', '1.4.10', '1.4.11', '1.4.12', '1.4.13',
  '2.1.1', '2.1.2', '2.1.4', '2.2.1', '2.2.2', '2.3.1', '2.4.1', '2.4.2', '2.4.3', '2.4.4', '2.4.5', '2.4.6', '2.4.7',
  '2.5.1', '2.5.2', '2.5.3', '2.5.4',
  '3.1.1', '3.1.2', '3.2.1', '3.2.2', '3.2.3', '3.2.4', '3.3.1', '3.3.2', '3.3.3', '3.3.4',
  '4.1.1', '4.1.2', '4.1.3',
]);

const RECOGNIZED_508_CH457_IDS = new Set([
  '402.1', '402.2', '402.2.1', '402.2.2', '402.2.3', '402.2.4', '402.2.5', '402.2.6',
  '402.3', '402.3.1', '402.3.2', '402.4', '402.5',
  '403.1', '404.1', '405.1', '406.1',
  '407.2', '407.3', '407.3.1', '407.3.2', '407.3.3', '407.4', '407.5', '407.6', '407.7',
  '407.8', '407.8.1', '407.8.2', '407.8.3',
  '408.2', '408.3', '409.1', '410.1', '411.1',
  '412.2', '412.2.1', '412.2.2', '412.3', '412.3.1', '412.3.2', '412.4', '412.5', '412.6', '412.7', '412.8', '412.8.1', '412.8.2', '412.8.3', '412.8.4',
  '413.1', '413.1.1', '413.1.2', '414.1', '414.1.1', '414.1.2', '414.1.3', '415.1', '415.1.1', '415.1.2',
  '501', '501.1', '502.2.1', '502.2.2', '502.2',
  '502.3.1', '502.3.2', '502.3.3', '502.3.4', '502.3.5', '502.3.6', '502.3.7', '502.3.8', '502.3.9', '502.3.10', '502.3.11', '502.3.12', '502.3.13', '502.3.14',
  '502.4', '503.2', '503.3', '503.4', '503.4.1', '503.4.2',
  '504.2', '504.2.1', '504.2.2', '504.3', '504.4',
  '702.1', '702.2', '702.3', '702.4', '702.5', '702.6', '702.7', '702.8', '702.9', '702.10',
]);

const RECOGNIZED_EN301549_EXTRA_IDS = new Set([
  '4.2.1', '4.2.2', '4.2.3', '4.2.4', '4.2.5', '4.2.6', '4.2.7', '4.2.8', '4.2.9', '4.2.10', '4.2.11',
  '5.1.2.1', '5.1.2.2', '5.1.3.1', '5.1.3.2', '5.1.3.3', '5.1.3.4', '5.1.3.5', '5.1.3.6', '5.1.3.7', '5.1.3.8',
  '5.1.3.9', '5.1.3.10', '5.1.3.11', '5.1.3.12', '5.1.3.13', '5.1.3.14', '5.1.3.15', '5.1.3.16',
  '5.1.4', '5.1.5', '5.1.6.1', '5.1.6.2', '5.1.6.3', '5.1.7', '5.1.8', '5.2', '5.3', '5.4', '5.5.1', '5.5.2', '5.6.1', '5.6.2', '5.7', '5.8', '5.9',
  '6.1', '6.2.1.1', '6.2.1.2', '6.2.2.1', '6.2.2.2', '6.2.2.3', '6.2.2.4', '6.2.3', '6.2.4', '6.3', '6.4', '6.5.2', '6.5.3', '6.5.4', '6.5.5', '6.5.6', '6.6',
  '7.1.1', '7.1.2', '7.1.3', '7.1.4', '7.1.5', '7.2.1', '7.2.2', '7.2.3', '7.3',
  '8.1.2', '8.1.3', '8.2.1.1', '8.2.1.2', '8.2.2.1', '8.2.2.2', '8.3.2.1', '8.3.2.2', '8.3.2.3', '8.3.2.4', '8.3.2.5', '8.3.2.6',
  '8.3.3.1', '8.3.3.2', '8.3.3.3', '8.3.4.1', '8.3.4.2', '8.3.5', '8.3.6', '8.4.1', '8.4.2.1', '8.4.2.2', '8.4.3', '8.5',
  '9.6', '10.6', '11.5.1', '11.5.2.1', '11.5.2.2', '11.5.2.3', '11.5.2.4', '11.5.2.5', '11.5.2.6', '11.5.2.7', '11.5.2.8', '11.5.2.9',
  '11.5.2.10', '11.5.2.11', '11.5.2.12', '11.5.2.13', '11.5.2.14', '11.5.2.15', '11.5.2.16', '11.5.2.17',
  '11.6.1', '11.6.2', '11.6.3', '11.7', '11.8.1', '11.8.2', '11.8.3', '11.8.4', '11.8.5',
  '13.1.2', '13.1.3', '13.1.4', '13.1.5', '13.1.6', '13.2', '13.3',
]);

/**
 * Identify valid official VPAT/WCAG/Section 508/EN 301 549 V3.2.1 criterion IDs outside VeriACR's
 * WCAG A/AA + 508 Ch.3/6 + EN Ch.12 core subset (e.g., WCAG AAA, 508 Ch.4/5/7, EN V3.2.1 Ch.4-11, 13).
 */
export function isRecognizedOutOfSubsetCriterionId(id) {
  const s = String(id || '').trim();
  if (!s) return false;
  if (RECOGNIZED_WCAG_AAA_IDS.has(s)) return true;
  if (RECOGNIZED_508_CH457_IDS.has(s)) return true;
  if (RECOGNIZED_EN301549_EXTRA_IDS.has(s)) return true;
  const enWcag = /^(?:9|10|11)\.(\d\.\d\.\d{1,2})(?:\.[12])?$/.exec(s);
  if (enWcag && EN_V321_WCAG21_TAILS.has(enWcag[1])) return true;
  return false;
}

export const EDITIONS = {
  WCAG: {
    id: 'WCAG',
    name: 'WCAG Edition',
    templateLabel: 'VPAT® Version 2.5Rev (WCAG)',
    standards: ['WCAG 2.0 (A, AA)', 'WCAG 2.1 (A, AA)', 'WCAG 2.2 (A, AA)'],
    chapters: ['wcag_a', 'wcag_aa'],
  },
  '508': {
    id: '508',
    name: 'Revised Section 508 Edition (Web & Support)',
    templateLabel: 'VPAT® Version 2.5Rev (508)',
    standards: ['WCAG 2.0 (A, AA)', 'Revised Section 508 (36 CFR Part 1194 — Ch. 3 FPC & Ch. 6 Support)'],
    chapters: ['wcag_a', 'wcag_aa', 's508_ch3', 's508_ch6'],
  },
  EU: {
    id: 'EU',
    name: 'EU EN 301 549 Edition (Web & Support)',
    templateLabel: 'VPAT® Version 2.5Rev (EU)',
    standards: ['WCAG 2.1 (A, AA)', 'EN 301 549 V3.2.1 (Ch. 9 Web via WCAG & Ch. 12 Support)'],
    chapters: ['wcag_a', 'wcag_aa', 'en301549_ch12'],
  },
  INT: {
    id: 'INT',
    name: 'International (INT — Web & Support) Edition',
    templateLabel: 'VPAT® Version 2.5Rev (INT)',
    standards: [
      'WCAG 2.0 / 2.1 / 2.2 (A, AA)',
      'Revised Section 508 (Ch. 3 FPC & Ch. 6 Support)',
      'EN 301 549 V3.2.1 (Ch. 9 Web via WCAG & Ch. 12 Support)',
    ],
    chapters: ['wcag_a', 'wcag_aa', 's508_ch3', 's508_ch6', 'en301549_ch12'],
  },
};

/**
 * Core Web UI criteria that are almost never "Not Applicable" for interactive web apps.
 * Used by Procurement Red-Flag Linter (RF-04).
 */
export const CORE_WEB_CRITERIA = new Set([
  '1.1.1',
  '1.3.1',
  '1.4.3',
  '2.1.1',
  '2.4.2',
  '2.4.7',
  '3.1.1',
  '3.3.2',
  '4.1.2',
]);

/**
 * All 56 WCAG 2.0 / 2.1 / 2.2 Level A & AA criteria as represented in VPAT® 2.5Rev.
 * `autoCoverage`: 'none' | 'partial' | 'obsolete'
 * Note: Even when `autoCoverage === 'partial'`, automated tools (axe-core/Playwright)
 * NEVER prove full conformance on their own — manual AT verification is still required.
 */
export const WCAG_CRITERIA = [
  // --- Level A (32 rows including obsolete 4.1.1 note per VPAT 2.5Rev) ---
  {
    id: '1.1.1',
    name: 'Non-text Content',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag111',
    autoCoverage: 'partial',
    manualCheck: 'Verify all meaningful images, icons, and charts have accurate, concise alt text in NVDA/VoiceOver and decorative graphics are hidden (alt="" or aria-hidden="true").',
  },
  {
    id: '1.2.1',
    name: 'Audio-only and Video-only (Prerecorded)',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag121',
    autoCoverage: 'none',
    manualCheck: 'If prerecorded audio-only or silent video-only media exists, verify text transcripts or audio alternatives are provided.',
  },
  {
    id: '1.2.2',
    name: 'Captions (Prerecorded)',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag122',
    autoCoverage: 'partial',
    manualCheck: 'Play embedded prerecorded videos and verify synchronized, accurate closed captions (not only unedited auto-captions).',
  },
  {
    id: '1.2.3',
    name: 'Audio Description or Media Alternative (Prerecorded)',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag123',
    autoCoverage: 'none',
    manualCheck: 'Confirm prerecorded video with essential visual information provides audio description or a complete text media alternative.',
  },
  {
    id: '1.3.1',
    name: 'Info and Relationships',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag131',
    autoCoverage: 'partial',
    manualCheck: 'Inspect heading hierarchy, semantic lists, data table headers (<th scope>), and form fieldsets using a screen reader.',
  },
  {
    id: '1.3.2',
    name: 'Meaningful Sequence',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag132',
    autoCoverage: 'none',
    manualCheck: 'Navigate DOM reading order with NVDA/VoiceOver and CSS disabled to confirm logical content sequence across modals and columns.',
  },
  {
    id: '1.3.3',
    name: 'Sensory Characteristics',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag133',
    autoCoverage: 'none',
    manualCheck: 'Review instructions and UI copy to ensure guidance never relies solely on shape, size, visual location, orientation, or sound.',
  },
  {
    id: '1.4.1',
    name: 'Use of Color',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag141',
    autoCoverage: 'partial',
    manualCheck: 'Check links, error states, badges, and charts in grayscale to ensure color is not the sole means of conveying information.',
  },
  {
    id: '1.4.2',
    name: 'Audio Control',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag142',
    autoCoverage: 'partial',
    manualCheck: 'Verify no audio auto-plays for >3 seconds without an immediately accessible pause/mute/volume mechanism.',
  },
  {
    id: '2.1.1',
    name: 'Keyboard',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag211',
    autoCoverage: 'partial',
    manualCheck: 'Complete every primary user workflow (login, menus, modals, tables, forms, dropdowns) using ONLY Tab, Shift+Tab, Enter, Space, Escape, and Arrow keys.',
  },
  {
    id: '2.1.2',
    name: 'No Keyboard Trap',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag212',
    autoCoverage: 'none',
    manualCheck: 'Tab into and out of every dialog, rich-text editor, date picker, and embedded iframe; verify Escape or standard keys release focus.',
  },
  {
    id: '2.1.4',
    name: 'Character Key Shortcuts',
    level: 'A',
    wcagVersion: '2.1',
    axeTag: 'wcag214',
    autoCoverage: 'none',
    manualCheck: 'Verify single-character keyboard shortcuts can be turned off, remapped, or are active only when a component has focus.',
  },
  {
    id: '2.2.1',
    name: 'Timing Adjustable',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag221',
    autoCoverage: 'partial',
    manualCheck: 'Test session timeouts or timed quizzes to ensure users are warned and can extend time by at least 10x with a simple action.',
  },
  {
    id: '2.2.2',
    name: 'Pause, Stop, Hide',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag222',
    autoCoverage: 'partial',
    manualCheck: 'Check carousels, live tickers, or auto-updating feeds (>5s) for accessible pause/stop/hide controls.',
  },
  {
    id: '2.3.1',
    name: 'Three Flashes or Below Threshold',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag231',
    autoCoverage: 'none',
    manualCheck: 'Confirm no UI animations, videos, or loaders flash more than 3 times in any 1-second period.',
  },
  {
    id: '2.4.1',
    name: 'Bypass Blocks',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag241',
    autoCoverage: 'partial',
    manualCheck: 'Press Tab on initial load to verify a functional visible "Skip to main content" link and semantic ARIA landmarks (<main>, <nav>).',
  },
  {
    id: '2.4.2',
    name: 'Page Titled',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag242',
    autoCoverage: 'partial',
    manualCheck: 'Verify every route/view in the SPA or multi-page app updates <title> uniquely and descriptively.',
  },
  {
    id: '2.4.3',
    name: 'Focus Order',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag243',
    autoCoverage: 'none',
    manualCheck: 'Tab through modals, drawers, and dynamic lists; verify focus moves logically into opened dialogs and returns to the trigger on close.',
  },
  {
    id: '2.4.4',
    name: 'Link Purpose (In Context)',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag244',
    autoCoverage: 'partial',
    manualCheck: 'Open the screen reader Links List (NVDA Insert+F7) to confirm no ambiguous "Click here" / "Read more" links without context.',
  },
  {
    id: '2.5.1',
    name: 'Pointer Gestures',
    level: 'A',
    wcagVersion: '2.1',
    axeTag: 'wcag251',
    autoCoverage: 'none',
    manualCheck: 'Verify any pinch-zoom, swipe, or multi-point gesture has a single-pointer button alternative.',
  },
  {
    id: '2.5.2',
    name: 'Pointer Cancellation',
    level: 'A',
    wcagVersion: '2.1',
    axeTag: 'wcag252',
    autoCoverage: 'none',
    manualCheck: 'Confirm interactive buttons/links trigger on click/up-event (not mousedown) so users can abort by moving pointer off-target.',
  },
  {
    id: '2.5.3',
    name: 'Label in Name',
    level: 'A',
    wcagVersion: '2.1',
    axeTag: 'wcag253',
    autoCoverage: 'partial',
    manualCheck: 'Verify visible button/input labels match the accessible name (aria-label does not contradict visible text for voice control).',
  },
  {
    id: '2.5.4',
    name: 'Motion Actuation',
    level: 'A',
    wcagVersion: '2.1',
    axeTag: 'wcag254',
    autoCoverage: 'none',
    manualCheck: 'Confirm no feature relies solely on device shaking/tilting without a standard UI control and disable option.',
  },
  {
    id: '3.1.1',
    name: 'Language of Page',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag311',
    autoCoverage: 'partial',
    manualCheck: 'Verify <html lang="..."> accurately matches the primary rendered language across localized views.',
  },
  {
    id: '3.2.1',
    name: 'On Focus',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag321',
    autoCoverage: 'none',
    manualCheck: 'Tab across all interactive controls and confirm receiving focus never triggers unexpected navigation, form submit, or modal popups.',
  },
  {
    id: '3.2.2',
    name: 'On Input',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag322',
    autoCoverage: 'none',
    manualCheck: 'Change select dropdowns, checkboxes, and radio buttons to verify no unexpected page reloads occur without prior notice.',
  },
  {
    id: '3.2.6',
    name: 'Consistent Help',
    level: 'A',
    wcagVersion: '2.2',
    axeTag: 'wcag326',
    autoCoverage: 'none',
    manualCheck: 'Check across multiple pages/screens that help links, contact info, or chat triggers appear in the same relative order.',
  },
  {
    id: '3.3.1',
    name: 'Error Identification',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag331',
    autoCoverage: 'none',
    manualCheck: 'Submit invalid forms and verify errors are described in text, programmatically tied via aria-describedby, and announced to screen readers.',
  },
  {
    id: '3.3.2',
    name: 'Labels or Instructions',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag332',
    autoCoverage: 'partial',
    manualCheck: 'Confirm every input has a persistent visible label (not placeholder-only) and required fields/formats are clearly indicated.',
  },
  {
    id: '3.3.7',
    name: 'Redundant Entry',
    level: 'A',
    wcagVersion: '2.2',
    axeTag: 'wcag337',
    autoCoverage: 'none',
    manualCheck: 'Walk through multi-step workflows (onboarding, checkout, forms) to verify previously entered user info is auto-populated or selectable.',
  },
  {
    id: '4.1.1',
    name: 'Parsing (Obsolete and removed in WCAG 2.2)',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag411',
    autoCoverage: 'obsolete',
    manualCheck: 'Per W3C WCAG 2.2 and ITI VPAT® 2.5Rev notes, 4.1.1 Parsing is obsolete in WCAG 2.2 and always considered satisfied for WCAG 2.0/2.1 web content.',
  },
  {
    id: '4.1.2',
    name: 'Name, Role, Value',
    level: 'A',
    wcagVersion: '2.0',
    axeTag: 'wcag412',
    autoCoverage: 'partial',
    manualCheck: 'Inspect custom components (tabs, accordions, comboboxes, toggles) with NVDA/JAWS/VoiceOver to verify accurate ARIA roles, states (aria-expanded/checked), and names.',
  },

  // --- Level AA (24 rows) ---
  {
    id: '1.2.4',
    name: 'Captions (Live)',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag124',
    autoCoverage: 'none',
    manualCheck: 'If live audio/video streaming exists, verify real-time captioning support is available.',
  },
  {
    id: '1.2.5',
    name: 'Audio Description (Prerecorded)',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag125',
    autoCoverage: 'none',
    manualCheck: 'Verify prerecorded video containing essential visual-only information includes synchronized audio description.',
  },
  {
    id: '1.3.4',
    name: 'Orientation',
    level: 'AA',
    wcagVersion: '2.1',
    axeTag: 'wcag134',
    autoCoverage: 'partial',
    manualCheck: 'Test mobile/tablet views in both portrait and landscape orientations to verify layout is not locked to one orientation.',
  },
  {
    id: '1.3.5',
    name: 'Identify Input Purpose',
    level: 'AA',
    wcagVersion: '2.1',
    axeTag: 'wcag135',
    autoCoverage: 'partial',
    manualCheck: 'Verify user-profile/login/billing fields include valid HTML autocomplete attributes (e.g., email, given-name, organization).',
  },
  {
    id: '1.4.3',
    name: 'Contrast (Minimum)',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag143',
    autoCoverage: 'partial',
    manualCheck: 'Check contrast on text over gradients, background images, disabled-looking placeholders, and hover/focus states (4.5:1 normal, 3:1 large).',
  },
  {
    id: '1.4.4',
    name: 'Resize Text',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag144',
    autoCoverage: 'partial',
    manualCheck: 'Zoom browser to 200% and verify all text scales without clipping, overlapping, or hidden controls.',
  },
  {
    id: '1.4.5',
    name: 'Images of Text',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag145',
    autoCoverage: 'none',
    manualCheck: 'Verify real styled text is used instead of rasterized text images (excluding brand logos).',
  },
  {
    id: '1.4.10',
    name: 'Reflow',
    level: 'AA',
    wcagVersion: '2.1',
    axeTag: 'wcag1410',
    autoCoverage: 'none',
    manualCheck: 'Resize viewport to 320 CSS px wide (or 1280px at 400% zoom) and verify zero horizontal scrolling or lost functionality (except data tables/toolbars).',
  },
  {
    id: '1.4.11',
    name: 'Non-text Contrast',
    level: 'AA',
    wcagVersion: '2.1',
    axeTag: 'wcag1411',
    autoCoverage: 'none',
    manualCheck: 'Measure contrast (>=3:1) for input borders, focus rings, checkboxes, toggle tracks, active tabs, and chart series against adjacent backgrounds.',
  },
  {
    id: '1.4.12',
    name: 'Text Spacing',
    level: 'AA',
    wcagVersion: '2.1',
    axeTag: 'wcag1412',
    autoCoverage: 'partial',
    manualCheck: 'Apply WCAG text-spacing bookmarklet (line-height 1.5x, letter-spacing 0.12em, word-spacing 0.16em) and confirm no clipped text or broken layouts.',
  },
  {
    id: '1.4.13',
    name: 'Content on Hover or Focus',
    level: 'AA',
    wcagVersion: '2.1',
    axeTag: 'wcag1413',
    autoCoverage: 'none',
    manualCheck: 'Test tooltips and hover popovers: verify they are dismissible (Escape), hoverable (pointer can move onto tooltip), and persistent.',
  },
  {
    id: '2.4.5',
    name: 'Multiple Ways',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag245',
    autoCoverage: 'none',
    manualCheck: 'Verify users can locate pages via at least two mechanisms (e.g., primary navigation + search, breadcrumbs, or sitemap).',
  },
  {
    id: '2.4.6',
    name: 'Headings and Labels',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag246',
    autoCoverage: 'none',
    manualCheck: 'Review section headings and form labels across screens to ensure they clearly describe their topic or purpose.',
  },
  {
    id: '2.4.7',
    name: 'Focus Visible',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag247',
    autoCoverage: 'none',
    manualCheck: 'Tab across every interactive element on light and dark backgrounds and verify a clear, unmistakable keyboard focus indicator is always visible.',
  },
  {
    id: '2.4.11',
    name: 'Focus Not Obscured (Minimum)',
    level: 'AA',
    wcagVersion: '2.2',
    axeTag: 'wcag2411',
    autoCoverage: 'none',
    manualCheck: 'Tab through pages with sticky headers, cookie banners, or chat widgets to ensure focused elements are never completely hidden behind sticky UI.',
  },
  {
    id: '2.5.7',
    name: 'Dragging Movements',
    level: 'AA',
    wcagVersion: '2.2',
    axeTag: 'wcag257',
    autoCoverage: 'none',
    manualCheck: 'Verify any drag-and-drop list, Kanban board, slider, or file uploader provides a single-pointer click/button alternative.',
  },
  {
    id: '2.5.8',
    name: 'Target Size (Minimum)',
    level: 'AA',
    wcagVersion: '2.2',
    axeTag: 'wcag258',
    autoCoverage: 'partial',
    manualCheck: 'Check small icon buttons, pagination controls, and close icons to ensure >=24x24 CSS px target size or adequate spacing.',
  },
  {
    id: '3.1.2',
    name: 'Language of Parts',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag312',
    autoCoverage: 'partial',
    manualCheck: 'If pages contain passages in another human language, verify lang="..." attributes are set on those elements.',
  },
  {
    id: '3.2.3',
    name: 'Consistent Navigation',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag323',
    autoCoverage: 'none',
    manualCheck: 'Confirm top navigation, sidebar links, and footer menus stay in the same relative order across application routes.',
  },
  {
    id: '3.2.4',
    name: 'Consistent Identification',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag324',
    autoCoverage: 'none',
    manualCheck: 'Confirm repeated icons/controls with the same function (e.g., Search, Export, Delete) use consistent labels and alt text throughout.',
  },
  {
    id: '3.3.3',
    name: 'Error Suggestion',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag333',
    autoCoverage: 'none',
    manualCheck: 'Trigger validation errors on forms and verify actionable recovery suggestions are shown (unless security prohibits).',
  },
  {
    id: '3.3.4',
    name: 'Error Prevention (Legal, Financial, Data)',
    level: 'AA',
    wcagVersion: '2.0',
    axeTag: 'wcag334',
    autoCoverage: 'none',
    manualCheck: 'For destructive deletes, billing, or legal submissions, verify actions are reversible, checked before submit, or confirmed explicitly.',
  },
  {
    id: '3.3.8',
    name: 'Accessible Authentication (Minimum)',
    level: 'AA',
    wcagVersion: '2.2',
    axeTag: 'wcag338',
    autoCoverage: 'none',
    manualCheck: 'Verify login does not block password paste/password managers and does not require a cognitive puzzle/CAPTCHA without an accessible alternative.',
  },
  {
    id: '4.1.3',
    name: 'Status Messages',
    level: 'AA',
    wcagVersion: '2.1',
    axeTag: 'wcag413',
    autoCoverage: 'none',
    manualCheck: 'Trigger toast notifications, search result counts, and async save confirmations with NVDA/VoiceOver to confirm role="status"/aria-live announcements without stealing focus.',
  },
];

export const SECTION_508_CHAPTER_3 = [
  { id: '302.1', name: 'Without Vision', chapter: 's508_ch3', description: 'Where a visual mode of operation is provided, ICT shall provide at least one mode of operation that does not require user vision (when unaddressed by Ch. 4/5 per E204.1).' },
  { id: '302.2', name: 'With Limited Vision', chapter: 's508_ch3', description: 'Where a visual mode is provided, ICT provides a mode enabling users to make use of limited vision (e.g., magnification/contrast).' },
  { id: '302.3', name: 'Without Perception of Color', chapter: 's508_ch3', description: 'Where a visual mode is provided, ICT provides a mode that does not require user perception of color.' },
  { id: '302.4', name: 'Without Hearing', chapter: 's508_ch3', description: 'Where an audible mode of operation is provided, ICT provides at least one mode that does not require user hearing.' },
  { id: '302.5', name: 'With Limited Hearing', chapter: 's508_ch3', description: 'Where an audible mode is provided, ICT provides a mode enabling users to make use of limited hearing.' },
  { id: '302.6', name: 'Without Speech', chapter: 's508_ch3', description: 'Where speech is used for input, control, or operation, ICT provides at least one mode that does not require user speech.' },
  { id: '302.7', name: 'With Limited Manipulation', chapter: 's508_ch3', description: 'Where a manual mode of operation is provided, ICT shall provide at least one mode of operation that does not require fine motor control or simultaneous manual operations.' },
  { id: '302.8', name: 'With Limited Reach and Strength', chapter: 's508_ch3', description: 'Where a manual mode of operation is provided, ICT provides a mode operable with limited reach and limited strength.' },
  { id: '302.9', name: 'With Limited Language, Cognitive, and Learning Abilities', chapter: 's508_ch3', description: 'ICT shall provide features making its use by individuals with limited cognitive, language, and learning abilities simpler and easier.' },
];

export const SECTION_508_CHAPTER_6 = [
  { id: '602.2', name: 'Accessibility and Compatibility Features', chapter: 's508_ch6', description: 'Documentation shall list and explain how to use the accessibility and compatibility features required by Chapters 4 and 5.' },
  { id: '602.3', name: 'Electronic Support Documentation', chapter: 's508_ch6', description: 'Documentation in electronic format, including Web-based self-service support, shall conform to all Level A and Level AA Success Criteria in WCAG 2.0.' },
  { id: '602.4', name: 'Alternate Formats for Non-Electronic Support Documentation', chapter: 's508_ch6', description: 'Where support documentation is only provided in non-electronic formats, alternate formats usable by individuals with disabilities shall be provided upon request.' },
  { id: '603.2', name: 'Information on Accessibility and Compatibility Features', chapter: 's508_ch6', description: 'ICT support services shall include information on the accessibility and compatibility features required by 602.2.' },
  { id: '603.3', name: 'Accommodation of Communication Needs', chapter: 's508_ch6', description: 'Support services shall be provided directly to the user or through a referral to a point of contact to accommodate communication needs.' },
];

export const EN301549_CHAPTER_12 = [
  { id: '12.1.1', name: 'Accessibility and compatibility features', chapter: 'en301549_ch12', description: 'Product documentation shall list and explain how to use the accessibility and compatibility features of the ICT.' },
  { id: '12.1.2', name: 'Accessible documentation', chapter: 'en301549_ch12', description: 'Product documentation shall be provided in at least one electronic format that meets Clause 9 (Web) or Clause 10 (Non-web documents).' },
  { id: '12.2.2', name: 'Information on accessibility and compatibility features', chapter: 'en301549_ch12', description: 'ICT support services shall provide information on the accessibility and compatibility features included in product documentation.' },
  { id: '12.2.3', name: 'Effective communication', chapter: 'en301549_ch12', description: 'ICT support services shall accommodate communication needs directly or through a referral point of contact.' },
  { id: '12.2.4', name: 'Accessible documentation (Support)', chapter: 'en301549_ch12', description: 'Documentation provided by support services shall be made available in at least one electronic format meeting Clause 9 (Web) or Clause 10 (Non-web documents).' },
];

export const ALL_CRITERIA_MAP = new Map([
  ...WCAG_CRITERIA.map((c) => [c.id, c]),
  ...SECTION_508_CHAPTER_3.map((c) => [c.id, c]),
  ...SECTION_508_CHAPTER_6.map((c) => [c.id, c]),
  ...EN301549_CHAPTER_12.map((c) => [c.id, c]),
]);

export function getCriteriaForEdition(editionId = 'INT', options = {}) {
  const edition = EDITIONS[editionId] || EDITIONS.INT;
  const rawVer = String(options.wcagVersion || '2.2').trim();
  const excludeObsolete = Boolean(options.excludeObsolete);
  const filterWcag = (list) => {
    let out = list;
    if (rawVer === '2.0' || rawVer === 'unknown') out = out.filter((c) => c.wcagVersion === '2.0');
    else if (rawVer === '2.1') out = out.filter((c) => c.wcagVersion !== '2.2');
    if (excludeObsolete && (rawVer === '2.2' || rawVer === 'unknown')) {
      out = out.filter((c) => c.autoCoverage !== 'obsolete');
    }
    return out;
  };
  const stdLabel =
    rawVer === 'unknown'
      ? 'WCAG 2.x (Detected baseline)'
      : rawVer === '2.0'
        ? 'WCAG 2.0'
        : rawVer === '2.1'
          ? 'WCAG 2.0 / 2.1'
          : 'WCAG 2.0 / 2.1 / 2.2';
  const groups = [];
  if (edition.chapters.includes('wcag_a')) {
    groups.push({
      id: 'wcag_a',
      title: 'Table 1: Success Criteria, Level A',
      standard: stdLabel,
      criteria: filterWcag(WCAG_CRITERIA.filter((c) => c.level === 'A')),
    });
  }
  if (edition.chapters.includes('wcag_aa')) {
    groups.push({
      id: 'wcag_aa',
      title: 'Table 2: Success Criteria, Level AA',
      standard: stdLabel,
      criteria: filterWcag(WCAG_CRITERIA.filter((c) => c.level === 'AA')),
    });
  }
  if (edition.chapters.includes('s508_ch3')) {
    groups.push({
      id: 's508_ch3',
      title: 'Chapter 3: Functional Performance Criteria (FPC)',
      standard: 'Revised Section 508',
      criteria: SECTION_508_CHAPTER_3,
    });
  }
  if (edition.chapters.includes('s508_ch6')) {
    groups.push({
      id: 's508_ch6',
      title: 'Chapter 6: Support Documentation and Services',
      standard: 'Revised Section 508',
      criteria: SECTION_508_CHAPTER_6,
    });
  }
  if (edition.chapters.includes('en301549_ch12')) {
    groups.push({
      id: 'en301549_ch12',
      title: 'Chapter 12: Documentation and Support Services',
      standard: 'EN 301 549',
      criteria: EN301549_CHAPTER_12,
    });
  }
  return groups;
}
