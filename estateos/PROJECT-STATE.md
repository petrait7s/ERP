# PROJECT STATE

_Last updated: 2026-12-01_

## Done
- **Platform**: Electron 38 + electron-vite, strict TypeScript, sandboxed renderer, strict CSP, single typed IPC channel with Zod validation on every method, structured error codes, rotating logs with secret redaction, global + per-tab error boundaries with "copy diagnostics", form draft recovery, single-instance lock, window state persistence, custom Windows-11-style title bar.
- **Database layer**: `DatabaseAdapter` with SQLite (default, WAL, FK on), PostgreSQL, MySQL/MariaDB, SQL Server via Kysely; engine-neutral forward-only migrations with automatic pre-migration backup; integrity check + automatic recovery from a corrupt SQLite file; data migration tool with row-count and checksum verification; export to standalone SQLite; Database connection manager UI with encrypted password (safeStorage); switch flow with mandatory backup and rollback.
- **Security**: Argon2id passwords (WASM), lockout, idle auto-lock with PIN/password unlock, RBAC (module × action, sensitive-field hiding, project access), approval engine (3 levels, delegation, comments), tamper-evident audit log.
- **All modules in the brief** (see USER-MANUAL.md): projects/land/permits, CRM, units & pricing, bookings & installment engine, collections & cheques, cancellations/transfers/registrations/handovers, procurement (PR → CS → PO → GRN → bill → payment, 3-way match), multi-store inventory (weighted average), BOQ & rate library, contractors/work orders/measurement book/running bills, labour, DPR with photos, snags, milestones & Gantt, floor progress, equipment, safety & quality, double-entry accounts with automatic postings, bank reconciliation, loans, fixed assets, inter-project transfers, VAT/AIT registers, opening balances, period lock & year close, HR & payroll.
- **Dashboards**: owner, sales, accounts, site, store — KPI tiles, charts and lists, all with drill-down.
- **Reports**: 120+ (≈60 analytic + automatic registers for every business entity) with parameters, chart, drill-down, presets, Excel/CSV/PDF export and print.
- **Printing**: letterhead templates, bilingual — money receipt (two copies, amount in words EN/BN), booking form, sale agreement, allotment letter, payment schedule, demand letter, due notice, customer statement, KYC, possession letter, completion certificate, registration estimate, PO, GRN, requisition, comparative statement, purchase bill, payment/journal vouchers, RA bill, payment certificate, work order, issue slip, payslips, salary sheet, wage sheet, DPR (with photos), landowner statement, party ledgers, generic printout for every record; user-overridable HTML templates with placeholders.
- **Bangladesh specifics**: ৳ with lakh/crore grouping, Bangla digits option, Bangla calendar, amount in words, NID/mobile validation & normalisation, bKash/Nagad/Rocket references, area units (sft, katha, bigha, decimal, shatak, acre, sqm), developer–landowner ratios, registration costs, Mushak-style VAT/VDS and AIT/TDS, bundled division/district/upazila/union data.
- **UX**: Fluent 2 theme with 6 accents, light/dark/high-contrast, comfortable/compact; multi-tab workspace restored on relaunch; Ctrl+K palette with global search; keyboard shortcuts (F1 sheet); virtualised data grid; empty states, skeleton loaders, confirm dialogs with undo for deletes; setup wizard; login/splash; notifications panel.
- **Backup/restore**: daily automatic with retention and custom folder, manual (optional AES-256-GCM encryption), verify, copy to drive, one-click restore with safety backup.
- **Import/export**: Excel/CSV import wizard with column mapping, validation-only dry run and per-row error report (customers, units, vendors, items, leads, contractors, employees, opening balances, bank statements); BOQ import/export; every list/report to Excel/CSV/PDF.
- **License**: offline Ed25519-signed keys, machine binding, expiry + grace, 30-day trial, vendor key tool.
- **Demo data**: 3 projects, 230 units, 120 customers, 110 bookings with ~450 posted receipts, cheques, cancellation, transfer, handovers, landowners, permits, milestones, procurement cycle, BOQ, contractor bills, labour, DPRs with photos, snags, payroll, loan, fixed assets — fully posted ledger; one-click removal.
- **Packaging**: electron-builder (NSIS installer with EULA & shortcuts, uninstaller keeps data, portable .exe, AppImage, .deb), icons, auto-update (generic provider), GitHub Actions workflow, code-signing via secrets.
- **Quality gates**: `npm run lint` (0 warnings), `npm run typecheck`, 21 unit tests, 7 integration tests (full flow, every report and print template, audit chain, encrypted backup, migration tool, demo removal), Playwright e2e smoke of the real app, packaged-app smoke test.

## Remaining for go-live (customer specific)
1. Name/logo: `src/shared/app-config.ts`, `electron-builder.yml`, `build/icon.*` (README §4).
2. License keys: `npm run license:init`, rebuild, issue keys (README §5).
3. Server database (if wanted): create an empty PostgreSQL/MySQL/SQL Server database and use Settings → Database → Migrate & switch. The drivers are implemented; only SQLite has been exercised end-to-end in automated tests, so test the chosen server once at the client before going live.
4. Optional: code-signing certificate (`CSC_LINK`, `CSC_KEY_PASSWORD`), update server URL.

## Known limitations
- Reports and imports run in the main process (async, not a worker thread); very large reports can briefly delay other requests (the UI stays responsive).
- In list screens, grouping and the totals row act on loaded rows (pages load as you scroll); reports always compute full totals.
- Saved list views and report presets are stored per computer/user profile, not in the database.
- Scheduled automatic export of report presets to a folder is not implemented (presets can be run and exported manually).
- District/upazila fields are free text; the bundled geo dataset is available through `app.geo` for future dropdowns.
- Some server-side error messages are English only; all labels, menus and printouts are bilingual.
- Grid inline editing is not provided; editing happens in record forms and line editors.
- macOS builds are not configured.
- Windows installer build is verified by CI; the e2e suite runs on Linux.
