# ETS. DIEU MERCI — web app (`jean-client`)

React 19 + TypeScript + Vite 7 interface for ETS. DIEU MERCI (Lubumbashi): point of sale, receipts with
secure QR codes, stock, cash in / cash out, debts, exchange rate, dashboard, reports and the audit log.
Works on phones, tablets and desktops, as an installable PWA, in **French (default) and English**.

---

## 1. Requirements

- Node.js 22 or newer
- The API (`jean-server`) running and reachable

## 2. Install and run

```bash
npm install
cp .env.example .env          # VITE_API_URL=http://localhost:5000/api
npm run dev                   # http://localhost:5173
```

| Variable | Purpose |
|---|---|
| `VITE_API_URL` | API base URL, ending in `/api`. A production build refuses anything other than `https://`. |

## 3. Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Type check (`tsc -b`) then production build in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | ESLint (must stay at 0 errors / 0 warnings) |
| `npm test` | Unit and architecture tests (`node --test`, includes the translation key checks) |
| `npm run test:component` | Component tests (Vitest + Testing Library) |

Deployment: `netlify.toml` redirects every route to `index.html` (single-page app).

## 4. Project layout

```
src/
  App.tsx                    routes, lazy pages, guards (RequireAuth / RequireModule / RequireRole)
  config/navigation.ts       menu (who sees what: src/access, a copy of the server catalogue)
  i18n/                      translations (see §6)
  styles/system.css          design system: Forest Green + Ivory + Charcoal tokens and shared patterns
  index.css                  Tailwind 4 theme and base components (cards, buttons, tables, dialogs)
  components/
    finance/                 TrendChart (Recharts) and FinancialTrend for the reports page
    inventory/               period picker, stock card, stock movements, charts
    ui/                      Dialog, ResponsiveTable, PageHeader, States, LanguageToggle, …
  pages/                     one folder or file per screen
  printing/                  every printed document and the print service (see §8)
  utils/                     pricing, formatting, receipt scanning, stock helpers
test/                        node tests (*.test.ts) and component tests (*.vitest.test.tsx)
```

### Light and dark appearance

The app follows the device's light/dark setting by default and switches live, without a reload.
The appearance switch (sidebar footer, the phone "Plus" sheet, and the login screen) offers
**Système · Clair · Sombre**; a pinned choice is stored on that device only (`localStorage` key
`ui.theme`) and is shared by open tabs. `src/lib/systemTheme.ts` applies it to
`<html data-color-scheme>`; `index.css` and `styles/system.css` remap their colour tokens under
`html[data-color-scheme="dark"]`. When adding styles, use the role tokens (`--surface`,
`--surface-raised`, `--text`, `--text-strong`, `--divider`, `--on-primary`, …) or Tailwind palette
classes instead of literal colours so both themes stay readable.

## 5. Screens

| Screen | Who | Notes |
|---|---|---|
| New sale (`/new-sale`) | sales roles | Cart in USD or FC, walk-in or registered customer, receipt + stub with QR. **Transfert de stock** (`src/stockTransfers/`): the stock manager asks to send stock to another shop, one request at a time; the administrator confirms or refuses; the printed slip is scanned once in "Contrôle sortie". Shops are defined in Administration, « Boutiques ». Only administrators see stock quantities |
| Payment approval / exit control | supervisors | Scan the receipt QR (USB reader or camera) |
| Sales, entries, expenses history | sales roles | Search, period picker, reprint, edit with reason, admin summaries. Administrators also find a receipt with the camera (`src/components/receipts/ReceiptFinder.tsx`) |
| Products (`/products`) | admin, manager, stock | Catalogue, stock levels and availability (no prices: every price is typed at the till) |
| Dashboard (`/dashboard`) | admin | Opening / closing stock, and per sold item a plain-language story: what it started with, what came in, what was sold, what is left. Opens as a table |
| Reports (`/reports`) | admin (password re-check, required by the server for every figure) | Trend chart from zero (revenue, money in, validated expenses, net cash) with peak / lowest / average marks, any calendar month, KPIs, “(sales + money in) − validated expenses = net cash”, best products and customers, PDF report |
| Audit log (`/audit`) | admin | Every user action; suspicious ones in red, with the reason and a review note. The server keeps two days (`AUDIT_RETENTION_DAYS`) |
| Receipt settings (`/admin/receipts`) | admin | Message of a season with its first and last day (both included, Lubumbashi time), header and footer of every receipt, preview, printing on this device |
| Exchange rate (`/rate`) | admin, manager | Warns when the new rate moves 10 % or more |
| Administration (`/admin`) | admin | Accounts, roles, modules and actions of each user (`src/access/AccessEditor.tsx`) |

The menu only hides what the user was not given. **The server checks every request again** — a user who forces a URL
or calls the API directly is refused and the attempt is recorded in the audit log.

**The server first**: no operation is shown, printed or counted before the server has confirmed it, and receipts use what the
server recorded. Creations carry a key (`src/lib/attemptKey.ts`) so that sending again after a lost answer never records twice.
The exchange rate is the server's: a page with another one is refused (`RATE_CHANGED`), reloads it and asks to check again.

**Inactivity**: a warning at 4 min 30; after five minutes without real use the app signs out, and the server ends the session by itself. Real use is
reported by `src/lib/activityReport.ts`.

There is no home page: `/` opens the first module the account may use.

**Histories** (sales, cash in, cash out): administrators choose any period; every other role sees the current day
only, without a calendar. The server enforces it (`jean-server/utils/historyScope.js`).

### Calendar, exports and the sale screen

- `components/inventory/PeriodPicker.tsx` is the one calendar of every module: day, week, month or year, today on
  opening, never the future. It shows wherever the user may read earlier periods; the others keep today only.
- `exports/`: every module has "PDF" and "Imprimer". All the records of the period are read from the server when a
  button is pressed, and laid out 50 per sheet; the totals are those of the server.
- New sale fits the screen. From 768 px: typing on the left, cart and payment on the right. On a phone: two panes and
  one button at the bottom that follows the sale (add, see the cart, confirm).

## 6. Languages (FR / EN)

- `i18next` + `react-i18next`; files: `src/i18n/locales/fr.json` and `en.json` (same keys, checked by
  `test/i18nKeys.test.ts`).
- **French is the default.** The FR / EN switch is in the sidebar footer, the mobile “More” sheet and
  the login page. The change is instant (no reload, typed data is kept) and remembered on the
  device (`localStorage` key `ui.language`).
- Use `useTranslation()` in components and `tr(key, frenchFallback)` (`src/i18n/translate.ts`) in plain modules.
- Formatting: `src/i18n/format.ts`. USD amounts are always written `$1,234.56`; FC amounts and dates follow the
  language.
- Server messages are translated by `src/i18n/serverMessages.ts` (known messages → current language).
- Database values never change with the language: entry sources / categories, payment methods and statuses are
  stored as before and only their label is translated (`src/utils/entryLabels.ts`).
- Receipts, stubs and PDFs are printed in the language in use.

To add a text: add the key to **both** JSON files, use `t("area.key")`, then run `npm test`.

## 7. Design system

Forest Green `#1f7a4d` / `#24613f`, Ivory `#f7f5ef` (cards `#fffdf9`), Charcoal `#18201b`. Tokens are in
`src/styles/system.css`; reuse its patterns (`kpi`, `report-table`, `dialog-panel`, `form-section`, `form-row`,
`segmented`) instead of one-off styles. Tables switch to cards on narrow screens (`ResponsiveTable`), and row
actions stay pinned on the right when a wide table scrolls.

## 8. Printing

Every document is printed by the **browser**, through the printer driver installed on the computer (USB, Ethernet or
Wi-Fi). The server never talks to a printer, and no extension or local program is needed.

- `src/printing/printService.ts` is the only code that opens a print dialog. It loads the document in a hidden frame
  (no pop-up), waits for the QR codes, images, fonts and layout, then opens the dialog. Jobs run one at a time.
- The receipt and the stub are **always two separate prints**: the receipt's dialog opens first, and the stub's opens
  when it closes. Both are checked before the first dialog opens.
- `saleDocuments.ts` (receipt, stub) and `cashDocuments.ts` (cash in / cash out) build the documents;
  `printDocument.ts` holds the thermal and A4 page styles. To print something new, build a `PrintDocument` and pass it
  to `usePrintJob()`.
- A receipt whose QR is missing or unreadable is never sent to the dialog. Receipt and stub share one QR image, made
  from the token issued by the server. Every QR code prints at 30.8 mm (`QR_SIZE_MM` in `receiptQr.ts`).
- The sale is recorded before printing starts, so a printing problem never changes or repeats it. The first print
  needs no connection. Each **extra copy** is authorized by the server and recorded in the audit log.
- The browser cannot tell whether paper came out. The app only says that the dialog was opened and closed.
- *Receipt settings → Printing on this device*: paper width, printable width, margin, page length,
  documents printed after a sale, preview and test print. These are stored per computer.
- Set in the **printer driver**, not in the app: printer choice, 80 mm roll format, paper cut (after each page or each
  document), blank-paper saving and density. In the print dialog, choose margins “Default” or “None”, scale 100, and
  turn headers and footers off.

### Two papers for an entry and an expense

An entry and a validated expense print two different papers, one dialog after the other: the one that leaves with the
person, then "EXEMPLAIRE CAISSE" (black band, large amount, two signatures) that stays with the cashier supervisor.
Both carry the same single-use QR code. Only the role `cashier_supervisor` scans it, in "Validation paiement"
("Dépenses et entrées"): once for the pair. Entries recorded before this have no code and print without one.

## 9. Notes

- `src/pages/pos/Pos.tsx` is an older POS screen that is no longer routed; the live screen is `pages/NewSale.tsx`.
- Products have no purchase or selling price to manage: prices are typed in New sale for each sale.


## Administrator notifications

Administrators (and only them — the server decides) get a bell with the unread count (sidebar and phone tab bar),
a dropdown of recent notifications on desktop, and the notification centre at `/notifications` (filters, day
groups, read/unread, delete, "load more"). Updates arrive live (`fetch` event stream, one connection per browser,
polling fallback paused when the app is hidden or offline).

Device notifications use Web Push through the custom service worker `src/sw.ts` (vite-plugin-pwa
`injectManifest`; same caching rules as before: precache, SPA fallback outside `/api`, network-only API, cached
images). Permission is requested only from the **Activer les notifications** button. On iPhone/iPad, Web Push works
only from the app installed on the home screen (iOS/iPadOS 16.4+). The unread count is also shown on the installed
app icon where the Badging API exists (Chrome/Edge desktop, installed iOS/iPadOS web apps); many Android launchers
show a dot or nothing — the in-app counter is always authoritative. Logout removes the device subscription, the
badge and the notifications already shown.

## Mon compte and Clôture de caisse

- `/admin`: administrators only. "Mot de passe" in the users list gives a user a new password (`src/account/ResetPasswordDialog.tsx`); the role opens `src/pages/admin/ChangeRoleDialog.tsx`; the "Mon compte" tab changes the administrator's own. No other role has a password screen.
- `/reports/cash-closing`: the cashier supervisor declares the counted cash; administrators reconcile and validate it, then make it the entry of the next day or of a chosen day, or mark it as taken. The supervisor's screen never receives the expected amounts. The closing is the counted cash − the net cash of the reports, computed by the server; `/reports` shows it with where it comes from (`src/pages/analytics/CashCheck.tsx`).
- `/payment-approval`: `src/expenseReceipts/ExpenseScanner.tsx` is the expense scan of the cashier supervisor, beside the sale scan. A selector shows one of them, sales first. The page reads the USB scanner once and recognises the receipt by its code (`EDM1:` sale, `DEP:` expense). An administrator sees the sale scan only; `/sortiehistory` has no scan.
- Sign-in by e-mail or phone number: `src/phone/` holds the calling codes, the searchable country list and the number field.
- `src/lib/request.ts` sends these operations to the network only, with no cache and no offline queue. A submission keeps its idempotency key until the declaration changes, so sending again after a lost answer is safe.
