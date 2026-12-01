# EstateOS — Real Estate ERP for Bangladesh

Desktop ERP for real estate developers: projects & land, CRM, unit inventory & pricing, bookings with installment
schedules, collections, cancellations/transfers/registration/handover, procurement & multi-store inventory, BOQ &
contractor running bills, site progress & labour, double-entry accounts with VAT/AIT registers, HR & payroll,
dashboards and 120+ reports. Bangla + English, works fully offline.

Built with Electron · React 18 · Fluent UI v9 · TypeScript · SQLite (better-sqlite3) via Kysely, with drivers for
PostgreSQL, MySQL/MariaDB and SQL Server.

---

## 1. Get the .exe from GitHub (no local setup needed)

1. Create a new GitHub repository and upload **the contents of this folder** (so `package.json` is at the repo root and
   `.github/workflows/build.yml` exists).
2. Open the repository → **Actions** → **Build installers** → **Run workflow**.
3. After ~10–15 minutes download the artifacts:
   - `EstateOS-win` → `EstateOS-Setup-1.0.0.exe` (installer) and `EstateOS-Portable-1.0.0.exe`
   - `EstateOS-linux` → `.AppImage` and `.deb`
4. Push a tag like `v1.0.0` to also publish a GitHub Release with the files.

The installer is not code-signed by default, so Windows SmartScreen shows “Unknown publisher” → **More info → Run
anyway**. To sign, add repository secrets `CSC_LINK` (base64 of your .pfx) and `CSC_KEY_PASSWORD`.

## 2. First run

The setup wizard asks for the company, language/theme, financial-year start, and the administrator account. Tick
**Load demo data** to get 3 projects, 230 units, 120 customers with payment history, purchases, contractor bills, site
reports and a fully posted ledger (removable later: Settings → Demo data).

Default roles: Owner, Accountant, Sales, Project Manager, Site Engineer, Store, HR, Viewer (Settings → Users & roles).

## 3. Develop locally

Requirements: Node.js 22, npm. (Windows: nothing else; native SQLite binaries are downloaded prebuilt.)

```bash
npm install
```

```bash
npm run dev          # start the app with hot reload
```

| Command | What it does |
|---|---|
| `npm run build` | compile main/preload/renderer into `out/` |
| `npm run build:win` | Windows NSIS installer + portable .exe in `dist/` (run on Windows or CI) |
| `npm run build:linux` | AppImage + .deb |
| `npm test` | unit tests (money, words, area, installment engine, allocation, taxes, registry) |
| `npm run test:integration` | full business flow on a real database: setup → demo data → booking → receipt → all reports & prints → backup → migration tool |
| `npm run test:e2e` | Playwright smoke test of the real Electron app (setup, booking, collection, print, reports, settings) |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript strict |
| `npm run db:migrate` | apply migrations to the configured database and exit |
| `npm run seed:demo` | load demo data into the configured database |

## 4. Rebranding (name, logo)

1. `src/shared/app-config.ts` → `name`, `nameBn`, `tagline`, `supportEmail`, `website`, `updateUrl`.
2. `electron-builder.yml` → `appId`, `productName`, `executableName`, `copyright`, `publish.url`; `package.json` → `name`, `productName`, `author`.
3. Replace `build/icon.png` (1024×1024) and `build/icon.ico` (256×256). Edit `build/license.txt` (installer EULA).
4. The company name/logo/letterhead on printouts are set inside the app: Settings → Company profile.

## 5. Licensing

Without a key the app runs a 30-day trial (`trialDays` in app-config). After expiry, data stays viewable/printable/
exportable but entries are blocked until a key is entered.

```bash
npm run license:init
```

Creates your own Ed25519 key pair: the private key goes to `.license/private.pem` (git-ignored — keep it safe and
backed up) and the public key is written into `src/main/license-pubkey.ts`. Rebuild the app after this.

```bash
npm run license:issue -- --licensee "ABC Developers Ltd" --expires 2027-12-31 --machine XXXXX-XXXXX-XXXXX-XXXXX
```

Prints a key. Use `--machine *` for a key that works on any computer. The customer finds the Machine ID and pastes the
key in Settings → License.

## 6. Database: local SQLite or a server

- Default: SQLite file in the user data folder (`%APPDATA%\EstateOS\data\estateos.db` on Windows), WAL mode, foreign keys on.
- Settings → Database: choose PostgreSQL / MySQL / SQL Server, enter host, port, database, user, password (stored
  encrypted with the OS keychain), **Test connection**, then **Migrate & switch**. A backup is taken first; every table
  is copied and verified (row count + checksum). If anything fails, the app stays on the current database.
- “Export to standalone SQLite file” copies a server database back to a single file.
- The target server database must exist and be empty; migrations create all tables (same schema on every engine).
- Multi-user on a server database: optimistic locking (record `version`) shows a reload prompt on conflicts.

## 7. Backup & restore

- Automatic daily backup on start/hourly check, with retention (Settings → Backup & restore; choose an external folder).
- Manual backup with optional AES-256 password encryption; verify; copy to USB; one-click restore (takes a safety backup first).
- Migrations and database switches always take a backup first. A damaged SQLite file is quarantined at start and the newest backup restored.

## 8. Auto-update

Upload the files from `dist/` (`latest.yml`, the Setup .exe and its `.blockmap`) to any web folder and put that URL in
Settings → Updates (or `updateUrl` in app-config). The app checks on start; downloads only after the user agrees.

## 9. Project layout

```
src/shared     entity registry (schema of ~90 business tables), money/words, BD helpers, installment & tax engines, IPC contract
src/main       Electron main: db adapter + migrations + migration tool, generic entity service, business modules
               (sales, procurement, inventory, construction, accounts/HR), ledger posting, reports, dashboards,
               print templates, backup, documents, licensing, updater, typed IPC with Zod validation
src/preload    minimal typed bridge (contextIsolation, sandbox)
src/renderer   React UI: shell (nav, tabs, command palette), data grid, forms, pages
resources      fonts for prints, Bangladesh division/district/upazila/union data
tests          unit, integration (Electron-node), e2e (Playwright)
```

See `ARCHITECTURE.md`, `PROJECT-STATE.md` and `USER-MANUAL.md`.
