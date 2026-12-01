# EstateOS architecture

## Processes
- **main** (Node): database, business rules, files, printing, backup, updates. All SQL lives here.
- **preload**: exposes only `window.api.call(method, params)`, an event subscription and window controls.
- **renderer** (React, sandboxed, `contextIsolation: true`, `nodeIntegration: false`, strict CSP, no remote content).

## IPC
One channel, `rpc`. `src/shared/ipc.ts` declares every method as `[params, result]`; `src/main/ipc/schemas.ts` holds a Zod
schema for every method; `src/main/ipc/handlers.ts` validates, checks the session/permissions/license, runs the service and
maps errors to stable codes (`AUTH`, `FORBIDDEN`, `VALIDATION`, `CONFLICT`, `LOCKED`, `RULE`, `LICENSE`, `INTERNAL`).

## Layers (main)
`ipc handler → service (core/entity-service + modules/*) → repository (core/repo) → DatabaseAdapter (db/adapter)`

- **Entity registry** (`src/shared/schema/*`): ~90 entities with fields, labels (EN/BN), sections, list columns, number
  series, line tables, workflow actions, print templates. It drives migrations, validation, generic CRUD, grids and forms.
- **Generic entity service**: list/get/save/delete/restore/lookup/actions with company scoping, project access restriction,
  sensitive-field hiding, uniqueness checks, optimistic locking, line upserts and audit — all in one transaction.
- **Modules** register hooks per entity (`beforeSave`, `afterSave`, `actions`) for business rules: pricing, schedules,
  allocation, stock moves, postings, approvals.
- **Ledger** (`modules/ledger.ts`): every financial document posts through `postVoucher()` in the same transaction
  (balanced, period-lock checked); reversals create mirror vouchers. Default Bangladesh chart of accounts with system keys.

## Database portability
- Kysely with dialects for SQLite, PostgreSQL, MySQL, SQL Server; repositories use only the query builder.
- Logical column types map per engine (`adapter.ts`): text ids (UUID v7), money as BIGINT paisa, dates as ISO text,
  booleans as integers. Pagination helper handles SQL Server `OFFSET/FETCH`.
- Every table: `id, company_id, created_at, updated_at, created_by, updated_by, deleted_at, version, device_id`.
- Forward-only migrations (`db/migrations.ts`) run on start after an automatic backup. Migration 001 materialises the v1
  registry; later schema changes must be appended as new migrations.
- Data migration tool (`db/migrate-data.ts`): copies tables in dependency order, verifies counts and checksums.
- Referential integrity is enforced in the service layer (ref existence on save, "in use" checks on delete) so data can
  be copied between engines without FK ordering problems.

## Money
Integer paisa everywhere. `src/shared/money.ts` is the single audited utility (parse, format with lakh/crore grouping,
multiply qty×rate, percentages, exact splits, amount in words EN/BN). No floating point money.

## Key engines (pure, unit-tested)
- `shared/installment.ts`: schedules (installment/quarterly/balloon/milestone/full), oldest-first allocation, late fees,
  ageing, cancellation refunds, registration costs.
- `shared/tax.ts`: VAT/VDS/AIT on bills, running-bill deductions (retention, advance recovery), unit pricing,
  absence deduction, depreciation.

## Accounting flows
| Document | Posting |
|---|---|
| Money receipt | Dr cash/bank (cheques → Cheques in hand) · Cr Advance from customers (fees → fee income) |
| Cheque cleared | Dr bank · Cr Cheques in hand |
| Handover | Dr Advance from customers · Cr Sales revenue; Dr Cost of sales · Cr WIP (area-proportional share) |
| GRN | Dr Inventory · Cr Goods received not invoiced |
| Purchase bill | Dr GRNI / expense / WIP · Cr Vendor payable, VAT payable (VDS), AIT payable |
| Material issue | Dr WIP–materials · Cr Inventory (weighted average) |
| Running bill | Dr WIP–contract · Cr Contractor payable, Retention, Advance recovery, VAT, AIT |
| Labour sheet / payroll | Dr WIP–labour / Salary · Cr advances, PF, tax, bank |
| Cancellation refund | Dr Advance from customers · Cr Cancellation income, bank |

## UI
Fluent UI v9 with a custom brand ramp, light/dark/high-contrast and compact density; frameless window with custom title
bar; collapsible navigation; multi-tab workspace restored on relaunch; Ctrl+K command palette with global search;
virtualised grid (TanStack Table + Virtual) with resize/reorder/pin/hide/group/multi-sort/totals/copy/export and saved
views; registry-driven forms with sections, line editors, validation, drafts and conflict handling; error boundaries per tab.
