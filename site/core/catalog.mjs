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
  { id: '302.1', name: 'Without Vision', chapter: 's508_ch3', description: 'At least one mode of operation that does not require user vision.' },
  { id: '302.2', name: 'With Limited Vision', chapter: 's508_ch3', description: 'Supports magnification, reflow, and contrast for limited vision.' },
  { id: '302.3', name: 'Without Perception of Color', chapter: 's508_ch3', description: 'Does not rely solely on color to convey information.' },
  { id: '302.4', name: 'Without Hearing', chapter: 's508_ch3', description: 'Does not require user hearing (captions/transcripts where applicable).' },
  { id: '302.5', name: 'With Limited Hearing', chapter: 's508_ch3', description: 'Supports enhanced audio clarity or text alternatives.' },
  { id: '302.6', name: 'Without Speech', chapter: 's508_ch3', description: 'Does not require user speech to operate.' },
  { id: '302.7', name: 'With Limited Manipulation', chapter: 's508_ch3', description: 'Operable via keyboard without fine motor gestures or dragging.' },
  { id: '302.8', name: 'With Limited Reach and Strength', chapter: 's508_ch3', description: 'Operable with limited reach and strength.' },
  { id: '302.9', name: 'With Limited Language, Cognitive, and Learning Abilities', chapter: 's508_ch3', description: 'Clear labels, consistent navigation, error suggestions, accessible auth.' },
];

export const SECTION_508_CHAPTER_6 = [
  { id: '602.2', name: 'Accessibility and Compatibility Features', chapter: 's508_ch6', description: 'Documentation lists and explains accessibility and compatibility features.' },
  { id: '602.3', name: 'Electronic Support Documentation', chapter: 's508_ch6', description: 'Electronic support documentation conforms to WCAG 2.0/2.1 Level AA.' },
  { id: '602.4', name: 'Alternate Formats for Non-Electronic Support Documentation', chapter: 's508_ch6', description: 'Alternate formats provided on request at no additional charge.' },
  { id: '603.2', name: 'Information on Accessibility and Compatibility Features', chapter: 's508_ch6', description: 'Support services provide information on accessibility features.' },
  { id: '603.3', name: 'Accommodation of Communication Needs', chapter: 's508_ch6', description: 'Support services accommodate communication needs of individuals with disabilities.' },
];

export const EN301549_CHAPTER_12 = [
  { id: '12.1.1', name: 'Accessibility and compatibility features', chapter: 'en301549_ch12', description: 'Product documentation lists and explains built-in accessibility features.' },
  { id: '12.1.2', name: 'Accessible documentation', chapter: 'en301549_ch12', description: 'Product documentation is provided in an accessible electronic format (WCAG 2.1 AA).' },
  { id: '12.2.2', name: 'Information on accessibility and compatibility features', chapter: 'en301549_ch12', description: 'ICT support services provide information on accessibility features.' },
  { id: '12.2.3', name: 'Effective communication', chapter: 'en301549_ch12', description: 'ICT support services accommodate communication needs directly or via relay.' },
  { id: '12.2.4', name: 'Accessible documentation (Support)', chapter: 'en301549_ch12', description: 'Documentation provided by support services is accessible.' },
];

export const ALL_CRITERIA_MAP = new Map([
  ...WCAG_CRITERIA.map((c) => [c.id, c]),
  ...SECTION_508_CHAPTER_3.map((c) => [c.id, c]),
  ...SECTION_508_CHAPTER_6.map((c) => [c.id, c]),
  ...EN301549_CHAPTER_12.map((c) => [c.id, c]),
]);

export function getCriteriaForEdition(editionId = 'INT', options = {}) {
  const edition = EDITIONS[editionId] || EDITIONS.INT;
  const wcagVer = String(options.wcagVersion || '2.2');
  const filterWcag = (list) => (wcagVer === '2.1' ? list.filter((c) => c.wcagVersion !== '2.2') : list);
  const stdLabel = wcagVer === '2.1' ? 'WCAG 2.0 / 2.1' : 'WCAG 2.0 / 2.1 / 2.2';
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
