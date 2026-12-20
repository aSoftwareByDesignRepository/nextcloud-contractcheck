# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 1.0.6 - 2026-12-20

### Fixed

- Release packaging: bundled runtime assets (`js/vendor`, `css/vendor`, public docs) are no longer dropped from the archive; the build now fails if any runtime file is missing.

### Changed

- Internal improvements and maintenance.

## 1.0.5 - 2026-12-17

### Fixed

- let desktop tables reflow within their wrap
- complete file-drop catalogs
- resync self-contained dropzone focus ring
- complete and fix Chinese (zh_CN/zh_TW) translations
- VerifyDeployedTree guard update + DI factory arity fix
- file-drop dropzone + resynced packs
- allow occ app:remove in UninstallRepairFlow (pack sync)
- keep responsive card content contained
- localize export and API wire copy
- style native file picker buttons
- wire l10n factory into API controller
- drop stale *TableCatalog import in UpgradeBackupIntegrityTest
- heal da/nb 'Start' verb-form cells to noun 'Startdato'
- resync config-transfer pack + ship ApiTrait strParam boundary
- heal wrong-sense + stale dependent cells from es sweep and label heals
- neutral pan-Spanish + usted register in es catalog

### Added

- transcreate store descriptions + summaries into 13 locales
- deployed-tree gate + contract registry update
- accept negative amounts (credits); upgrade-backup delete hardening
- declare agentExposure none (suite MCP readiness)

### Changed

- sync pending worktree changes
- resync config-transfer
- commit pending worktree changes
- resync app-feedback, config-transfer and support-us consumer copies
- import table catalog in backup integrity test
- archive activated contract fixtures through lifecycle
- refresh localized app metadata
- resync config-transfer hidden-input pin
- resync config-transfer disclosure affordance
- resync shared engine (apply locks released post-commit, REPLACE wipe in locked window)
- rewrite ZH-Hant app-store texts (summary/description)
- rewrite ZH app-store texts (summary/description)
- rewrite RU app-store texts (summary/description)
- rewrite TR app-store texts (summary/description)
- rewrite NB app-store texts (summary/description)
- rewrite DA app-store texts (summary/description)
- rewrite SV app-store texts (summary/description)
- rewrite PT app-store texts (summary/description)
- rewrite PL app-store texts (summary/description)
- rewrite IT app-store texts (summary/description)
- rewrite NL app-store texts (summary/description)
- rewrite ES app-store texts (summary/description)
- rewrite FR app-store texts (summary/description)
- rewrite DE+EN app-store texts (summary/description)
- register harmonization — cohort-aligned address forms, key-order sync
- re-sync pack drift (config-transfer/license-page/support-us)
- add full AGPL-3.0 license text
- preserve pending workspace changes

## 1.0.4 - 2026-11-25

### Fixed

- Fresh installs could never save Settings > Access — the first save
  always failed with "this record has been changed in the meantime"
  because the version-0 CAS token was rejected at the API boundary
- Group, user and document pickers showed blank rows and stored
  `undefined` instead of the real id — picks now display the proper
  name and save the correct gid/uid/file id
- Keyboard selection (Enter/Space) inside pickers works again —
  pointer-only selection was a WCAG 2.1.1 violation
- Viewers no longer see a document picker that can only error; viewer
  deep-links into the edit form redirect cleanly
- ICS feed: calendar name, events and descriptions are translated
- Turkish plural-form header corrected; zero-form plural arity fixed
  for tr/zh_*; missing plural msgids registered in l10n catalogs
- pt locale: doubled article ("o o seu perfil") healed
- Check-shell tokens: color-scheme pins restored

### Added

- Russian (ru) catalog

### Changed

- Store description rewritten and screenshots refreshed
- phpstan level-8 clean

## 1.0.3 - 2026-11-13

### Added
- Config & data transfer — encrypted test→prod pack
- Turkish locale; zh_CN and zh-Hant/zh_TW catalogs — complete translations
  across the app language set
- App Store screenshot set in info.xml

### Fixed
- Unique-index races translate to 409 CONFLICT, not 500
- App URLs routed through OC.generateUrl with index.php fallback
- Access door: deny-page recovery CTA no longer self-loops to the 403;
  honest allowlist copy + nav-track wallpaper guard
- Dialogs: margin:auto on pack dialog — the NC core reset no longer
  uncenters top-layer dialogs; ≤480 full-bleed selector; toast close armor
- Forms: select-matching control rule paints background-color (chevrons
  preserved), form field rhythm
- Transfer pack re-sync: schema cache, file-input specificity, sheet clip,
  positional t() interpolation

### Tests
- e2e: locale-agnostic login submit + canonical localhost baseURL
- e2e: occ-independent user provisioning fallback; serialized access-door spec
- e2e: rendered select-chevron contract (light + dark)
