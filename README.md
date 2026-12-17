# GreyBook

A Windows desktop app for a grey cloth wholesale business. It records purchases from suppliers, sales to customers and payments, and keeps party ledgers. Data is stored offline in a local SQLite database.

Built with Electron, React and TypeScript, with SQLite through better-sqlite3.

## Features

- **Purchases and Sales.** Each has its own list screen and entry form. You enter Lot No., PO (sales only), Meters, L-Short, Rejection, Rate and GST. Totals calculate live as you type, and money is rounded to the paisa.
  - **Lot No. is optional**, because it sometimes comes later. Add it with Edit when it arrives. Tick **No lot yet** on the Purchases or Sales list to find entries still waiting for one.
- **Qualities.** These are saved cloth qualities such as `40x40 / 133x72, 48" CVC 1/1 Auto Jet`.
  - The app comes with a **starter list of 2,179 grey cloth qualities**, taken from [data/Grey_Cloth_Qualities.xlsx](data/Grey_Cloth_Qualities.xlsx). New installs have them from the start, and existing databases get them on the next launch. A quality you'd already saved under the same name (in any letter case) is kept as you typed it, not duplicated.
  - Qualities you don't trade can be hidden: edit them on the Qualities screen and untick **Active**.
  - Every purchase and sale must have a Quality, chosen from the saved list (it autocompletes). Entries saved before qualities were added have none, and need one the next time they are edited.
  - To add a quality, type it in a Purchase or Sale form and press Enter on **+ Save new quality**, or add it on the **Qualities** screen.
  - Extra spaces and letter case are ignored, so near-duplicates are refused.
  - Renaming a quality updates every entry that uses it. A quality in use can't be deleted; mark it inactive to hide it from new entries.
  - Quality appears in the lists, registers, party ledger and lot report.
  - The lists, registers, lot report, party ledger and outstanding summary can all be filtered by quality. Payments and opening balances are recorded per party (and per lot), not per quality, so:
    - **Lot report:** the purchase and sale sides show the chosen quality only. All payments against the lot are still listed.
    - **Party ledger:** only that quality's sales and purchases, with totals. Payments and the opening/closing balance are left out.
    - **Outstanding summary:** becomes a billing summary for that quality. It shows each customer's and supplier's net meters and amounts, without paid amounts or balances.
- **GST rate.**
  - Set the rate once in **Settings**. Every new purchase and sale uses it, and the GST % box on the form is locked to it.
  - Changing the rate in Settings affects only entries made afterwards. Each entry stores its own rate, so saved entries and balances never change, even when you edit them.
  - To use a different rate on one entry, tick **Override** next to GST % and type it. The next entry goes back to the Settings rate.
- **Dashboard.** The app opens on it. For any "as of" date it shows:
  - profit or loss for this month and for the financial year so far (from 1 July)
  - what customers owe, what we owe suppliers and investors, cash in hand, bank, and GST payable or recoverable, with the five largest balances each way
  - unsold stock in meters and at cost, in total and by quality
- **Payments Received and Payments Paid.** Modes are Cash, Bank, Cheque and Online. Each payment has a reference or cheque number and can optionally be tagged with a lot. These pages are for suppliers and customers; investor and broker payments are recorded on their own pages.
- **Parties.** A party can be a **Supplier**, a **Customer** and an **Investor** at the same time; tick each type that applies. A **Broker** is a type on its own.
  - Each ticked type (except Broker) has its own opening balance, marked Dr or Cr.
  - Balances can be viewed per type or combined into one figure.
  - A type can't be unticked while the party has records of that type.
  - A party has a phone, address and NTN/GST number.
- **Investors.** An investor puts money into purchases. The **Investors** screen opens on a list of all investors with what each has invested, received, been owed in profit and paid, and their balance.
  - **Shares in purchases.** A purchase can be funded by several investors, each with a **share %** of its total with GST. Together the shares come to at most 100%; the rest is the business's own money. Add investors on the purchase form, or attach purchases afterwards on the **Investors** screen, where you can also change a share or detach a purchase.
  - **Money.** On an investor's page, record capital **received** from them, **profit owed** to them, and money **paid** to them.
  - **Profit owed** is an amount, or a percent of one of their received payments. It adds to what we owe them.
  - A payment to an investor can be marked as **paid for** one of their received payments. Each received payment then shows what's left to pay: received + profit owed − paid.
  - Investor balance = received + profit owed − paid. The funded purchases don't change it.
  - **Investor Statement** (under Reports) lists the purchases an investor funds and their account. Investors have their own section in the Outstanding Summary.
- **Brokers.** Record the payments made to each broker. Brokerage counts as an expense in the Profit & Loss.
- **Expenses.** Date, category, amount, mode, reference and remarks. Categories are your own list, managed like Qualities. The **Expense Report** totals them by category.
- **Purchases and Sales lists** show each party's balance, and a total row with Dr, Cr and net balance.
- **Reports.** Party Ledger, Sales Register, Purchase Register, Payments Ledger, Outstanding Summary, Lot Report, Investor Statement and Expense Report.
  - Every report shows one line per transaction.
  - Every report can be printed and exported to Excel (.xlsx) and PDF.
  - Wide ledgers print in landscape.
  - Saved files are named after the report, the party and the dates, for example `Purchase Register - Al-Noor Mills - 01 Dec 2026 to 31 Dec 2026.pdf`.
- **Financial statements.** Profit & Loss, Balance Sheet, Trial Balance, Cash & Bank Book and GST Summary. They default to the financial year from 1 July; the Cash & Bank Book defaults to the current month.
  - **Profit & Loss** figures are without GST. Brokerage, expenses and profit owed to investors count as expenses.
  - **Stock** is the unsold meters of each lot valued at that lot's purchase rate. Purchases without a lot number count as used.
  - **Cash and bank** start from the opening cash and opening bank set in **Settings**.
- **Users.**
  - On first launch you create the admin account.
  - The admin can add users, remove them and reset their passwords.
  - Passwords are stored as bcrypt hashes.
  - The app locks itself after 30 minutes idle. You can change this in Settings.
- **Backup and restore** of the whole database from Settings.

### Keyboard

| Where | Key | Action |
|---|---|---|
| List screens | `Alt+N` | New entry |
| List screens | `↑` / `↓`, `Enter`, `Delete` | Move between rows, edit the selected row, delete it (asks first) |
| Any form | `Tab` | Next field |
| Any form | `Enter` | Save |
| Any form | `Esc` | Close |
| Party dropdown | type, then `↑`/`↓` and `Enter` or `Tab` | Choose a party |
| Date boxes | type `05/11/2026`, `5.11.26` or `05112026`; `↑` / `↓`; `T` | Enter a date; next / previous day; today |
| Confirm dialogs | — | **Cancel** has focus, so pressing Enter by accident never deletes anything |

Dates are shown and typed as **dd/mm/yyyy** everywhere: lists, forms, reports, prints, PDF and Excel.

When you save a **new** purchase or sale, the form stays open for the next entry. Date, party, quality and GST settings are kept, and the cursor goes back to Lot No.

## How the numbers work

```
Net Meters        = Meters − L-Short − Rejection
Total (w/o GST)   = Net Meters × Rate              (rounded to paisa, half up)
GST Amount        = Total (w/o GST) × GST% / 100   (rounded to paisa, half up)
Total (with GST)  = Total (w/o GST) + GST Amount
```

Amounts are stored as whole numbers, so no floating-point error ever builds up:

| Value | Stored as | Example |
|---|---|---|
| Money | paisa | Rs 145.50 is stored as `14550` |
| Meters | hundredths of a meter | 1,250.50 m is stored as `125050` |
| GST % | basis points | 5% is stored as `500` |

The main process always recalculates totals before saving, so a total shown on screen is never trusted as-is.

**Ledger Dr/Cr rules** (from the business's point of view):

| Entry | Debit | Credit |
|---|---|---|
| Sale | ✓ | |
| Purchase | | ✓ |
| Payment received | | ✓ |
| Payment paid | ✓ | |

- Running balance = opening balance + debits − credits. Dr means the party owes you; Cr means you owe the party.
- In a ledger for a date range, the opening line includes the party's opening balance plus everything dated before the From date.
- On the same date, sales and purchases are listed before payments.

## Setup

Requirements:

- Windows 10 or 11, x64
- Node.js 22.12 or newer (developed on Node 24)
- No Visual Studio or C++ build tools are needed. better-sqlite3 13 ships prebuilt N-API binaries that work in both Node and Electron.

```bash
npm install
```

## Run in development

```bash
npm run dev
```

This opens the app with hot reload. On first run you are asked to create the admin account.

Data is stored in `%APPDATA%\GreyBook\greybook.db`. To use a different folder (for example a test database, or data on another drive), set `GREYBOOK_DATA_DIR`:

```powershell
$env:GREYBOOK_DATA_DIR = "D:\GreyBookData"; npm run dev
```

## Tests

```bash
npm test          # run once
npm run test:watch
```

The tests are in `tests/`:

- `calc.test.ts`: net meters, amounts, GST and rounding, including large values and the cases where plain float math goes wrong.
- `money.test.ts`: parsing typed numbers, Rs formatting and Dr/Cr display.
- `ledger.test.ts`: running balances for customers and suppliers, ordering rules and totals.
- `reports.test.ts`: the real schema in an in-memory SQLite database. It covers the party ledger (including the opening balance carried forward from before the From date), the outstanding summary, the lot report, and business-rule checks such as party type and L-Short + Rejection being less than Meters.
- `qualities.test.ts`: saving qualities (names kept exactly, duplicates refused), renaming, delete protection, inactive qualities, filtering by quality, and upgrading an existing database.
- `gst.test.ts`: which GST rate an entry uses (Settings rate, the rate saved on the entry, or an override).
- `investors.test.ts`: upgrading an existing database to schema 4, entries without a Lot No., investor rules (no trading, payments both ways, type changes), shares in purchases (the 100% limit, attach / change / detach, deleting a purchase) and the investor statement.

To type-check everything:

```bash
npm run typecheck
```

## Build the Windows installer

```bash
npm run dist
```

This type-checks, builds the app and runs electron-builder. The output is:

- `dist/GreyBook-Setup-<version>.exe`: the NSIS installer. It lets you choose the install folder and creates desktop and Start-menu shortcuts.
- `dist/win-unpacked/`: the unpacked app, useful for a quick test without installing.

Notes:

- **The installer is not code-signed.** Windows SmartScreen will warn the first time it runs; choose "More info → Run anyway". To sign it, configure a certificate for electron-builder (`CSC_LINK` / `CSC_KEY_PASSWORD`).
- **Branding files:**

  | File | What it is |
  |---|---|
  | `build/brand/` | The original logo files |
  | `build/icon.png` | The 512×512 app icon. electron-builder turns it into the `.ico` for the exe, shortcuts and installer |
  | `src/renderer/src/assets/logo-on-dark.png` | The sidebar logo |
  | `src/renderer/src/assets/logo-banner.png` | The banner on the login, setup and lock screens |

  If the logo changes, replace these files.
- **Uninstalling keeps your data** in `%APPDATA%\GreyBook`.

## Backup and restore

- **Settings → Back up now…** saves the whole database as a single `.db` file. It uses SQLite's online backup, so it's safe while the app is running. Any user can make a backup.
- **Settings → Restore from backup…** (admin only):
  - Checks that the file is a valid GreyBook database.
  - Saves the current data as `greybook.pre-restore-<date_time>.db` in the data folder.
  - Replaces the data with the backup and restarts the app.

Keep regular backups somewhere other than the PC itself, such as a USB drive or cloud folder.

## Project layout

```
src/
  shared/        Pure TypeScript used by both processes and the tests
    calc.ts        Entry calculations
    ledger.ts      Running balance and Dr/Cr rules
    money.ts       Fixed-point parsing and Rs formatting
    report.ts      ReportDoc model (one description → screen, print, PDF, Excel)
    reportHtml.ts  Print/PDF HTML (landscape, one line per row)
    validation.ts  zod schemas, re-checked in the main process
    ipc-contract.ts Typed list of every main-process method
  main/          Electron main process
    db/            Connection, migrations (PRAGMA user_version), repositories
    services/      auth (bcrypt, session, lock), records (business rules),
                   reports, backup, export (xlsx / pdf / print)
    ipc/handlers.ts One IPC channel, with access checks per method (public / session / user / admin)
  preload/       Exposes a single call(method, input) function to the UI
  renderer/      React UI: pages, components, hooks
tests/           Vitest unit and database tests
data/            Grey_Cloth_Qualities.xlsx: source of the starter qualities list
scripts/         generate-quality-seed.mjs: turns that spreadsheet into a migration
build/           App icon and original logo files (used by the installer, not shipped in the app)
```

### Database schema

The schema is in [src/main/db/migrations/](src/main/db/migrations/):

- `001_init.sql` creates `users`, `parties`, `trade_entries` (purchases and sales, told apart by `kind`), `payments` (received and paid, told apart by `direction`) and `settings`.
- `002_qualities.sql` adds the `qualities` table and `trade_entries.quality_id`. The column is nullable for entries saved before qualities existed; the app requires it on every save.
- `003_seed_qualities.sql` adds the starter qualities. It is **generated** from `data/Grey_Cloth_Qualities.xlsx` (column A of the "Qualities" sheet) by `npm run seed:qualities`; don't edit it by hand.

- `004_investors.sql` adds the Investor party type and the `purchase_investors` table (each investor's share of a purchase, in basis points), and makes `trade_entries.lot_no` optional. SQLite can't relax a constraint in place, so it rebuilds `parties` and `trade_entries`, keeping every row and id. The migration runner turns foreign keys off for each migration and runs `PRAGMA foreign_key_check` before committing.
- `005_payment_percent.sql` adds `payments.percent_bp` (a payment entered as a percent) and `payments.against_payment_id` (a payment to an investor against one of their received payments).
- `006_party_types_expenses.sql`:
  - replaces `parties.type` with the flags `is_supplier`, `is_customer`, `is_investor` and `is_broker`
  - moves opening balances to `party_openings`, one per account; for a "Both" party, the balance goes to the account that keeps its total the same
  - tags each payment with its `account` (`trade`, `investor` or `broker`)
  - adds `investor_profits`, `expense_categories` and `expenses`

**Changing the starter list:** a migration runs only once per database, so after a release has shipped `003`, don't edit it. Add a new migration instead (for example `007_more_qualities.sql` with `INSERT OR IGNORE INTO qualities (name) VALUES (...)`). Before that release, you can edit the spreadsheet and run `npm run seed:qualities` again.

CHECK constraints make sure stored totals always match their inputs. Parties that have transactions can't be deleted (`ON DELETE RESTRICT`). Mark them inactive instead.

To change the schema, add the next numbered file (`007_*.sql`) to `src/main/db/migrations/` and append it to `MIGRATIONS` in [src/main/db/migrate.ts](src/main/db/migrate.ts). Migrations run automatically at startup.

## License

Copyright 2026 Wajid Ali (trading as WaaliAzmi). Licensed under the [Apache License 2.0](LICENSE); see also [NOTICE](NOTICE).
