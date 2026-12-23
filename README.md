# VeriACR — Evidence-First VPAT® 2.5Rev & OpenACR Workbench

**Live browser workbench (100% local, zero file upload):** [https://veriacr.com](https://veriacr.com)

VeriACR is a zero-dependency Accessibility Conformance Report (ACR) workbench, procurement red-flag linter, Playwright `axe-core` WCAG 2.2 mapper, and multi-edition exporter built for B2B SaaS, EdTech, GovTech teams, and accessibility practitioners preparing for the **April 26, 2027 DOJ ADA Title II** deadline and **EU Accessibility Act (EN 301 549)** procurement reviews.

## Why VeriACR?

- **Zero file upload:** Word `.docx` VPATs are unzipped and inflated directly in the browser via `DecompressionStream('deflate-raw')` (zero third-party runtime dependencies).
- **10-Rule Procurement Red-Flag Linter:** Deterministically catches near-100% `"Supports"` rubber-stamping, blank/boilerplate remarks, illegal ITI conformance terms, banned accessibility overlay claims (`accessiBe`, `UserWay`, etc.), missing manual assistive-technology matrices (NVDA / JAWS / VoiceOver), stale dates (>12 months), structural missing/duplicate criteria, and direct contradictions against imported `axe-core` scans.
- **Honesty Guardrail for `axe-core`:** Automated violations auto-draft component remarks with selectors, while automated *passes* stay locked in `Needs Manual Review` (never auto-stamping `"Supports"` without manual keyboard/screen-reader testing).
- **Single-Source Multi-Edition Export + Version Diff:** Maintain one structured ACR and export VPAT® 2.5Rev Word `.docx` (WCAG / Revised Section 508 / EU EN 301 549 / INT), WCAG 2.2 AA standalone HTML, and GSA OpenACR YAML, plus version-to-version diffs (`v3.3 -> v3.4`).

## Quick Start (Zero-Dependency CLI)

Run directly with Node.js 20+ (no install required):

```bash
# Lint an existing Word .docx VPAT or OpenACR YAML against Playwright axe-core JSON in CI
npx -p https://veriacr.com/downloads/veriacr-1.0.0.tgz \
  veriacr lint ./docs/vpat-v3.4.docx --axe ./reports/playwright-axe.json --ci

# Convert GSA OpenACR YAML directly to VPAT 2.5Rev Word .docx, HTML, and YAML
npx -p https://veriacr.com/downloads/veriacr-1.0.0.tgz \
  veriacr export ./openacr.yaml --edition INT --format all

# Generate a structured buyer changelog between two releases
npx -p https://veriacr.com/downloads/veriacr-1.0.0.tgz \
  veriacr diff ./acr-v3.3.json ./acr-v3.4.json
```

## Free Browser Tools (No Signup)

- [VPAT Red-Flag Checker](https://veriacr.com/tools/vpat-red-flag-checker) — Audit `.docx` or OpenACR `.yaml` locally against 10 buyer rejection rules
- [OpenACR YAML → Word `.docx`](https://veriacr.com/tools/openacr-to-docx) — Bridge GSA OpenACR YAML to Word tables
- [Playwright `axe-core` → WCAG 2.2 Mapper](https://veriacr.com/tools/axe-to-vpat) — Honest violation mapping with manual review guardrail
- [Compare Two VPATs (Release Diff)](https://veriacr.com/tools/vpat-diff) — Surface closed gaps, regressions, deleted criteria, and date slips
- [Full Interactive Workbench](https://veriacr.com/workbench)
- [VeriACR Accessibility Statement](https://veriacr.com/accessibility)

## License & Trademark Notice

CLI and core schema tooling are MIT-licensed.

*"Voluntary Product Accessibility Template" and "VPAT" are registered service marks of the Information Technology Industry Council (ITI). VeriACR is an independent software tool and is not affiliated with or endorsed by ITI.*
