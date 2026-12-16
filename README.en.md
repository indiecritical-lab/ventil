<p align="center"><img src="docs/logo.svg" alt="Ventil logo" width="112"></p>

<h1 align="center">Ventil</h1>

<p align="center">
  <a href="https://github.com/indiecritical-lab/ventil/actions/workflows/ci.yml"><img src="https://github.com/indiecritical-lab/ventil/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.bestpractices.dev/projects/18092"><img src="https://www.bestpractices.dev/projects/18092/badge" alt="OpenSSF Best Practices"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/indiecritical-lab/ventil"><img src="https://api.scorecard.dev/projects/github.com/indiecritical-lab/ventil/badge" alt="OpenSSF Scorecard"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0-blue" alt="AGPL-3.0 licence"></a>
</p>

> *Français : [lire la documentation en français](README.md).*

Ventil is a small tool I wrote to manage the cash of my companies. Every month it tells me how much to set aside for VAT (TVA), social contributions (URSSAF) and corporate tax plus business property tax (IS + CFE), and what is really left. It runs on my server, and can run on yours.

It is made for the French legal forms: majority managers of a SARL, sole partners of an EURL, presidents of a SAS/SASU and managers of an SCI. The interface is in French, with an English version. French tax terms (TVA, URSSAF, IS, CFE…) are kept as they are, since they are what your accountant and the tax office use.

> [!WARNING]
> **Ventil gives estimates, not accounting or tax advice.** The rules are simplified (see [docs/MATH.md](docs/MATH.md), in French) and may be wrong in your case. Check the amounts with your accountant.

## Why

Every month, based on what my invoices had really brought in, I wanted to know how much to set aside for VAT, URSSAF and corporate tax, taking into account expenses, my pay and my partner's current account. I found no service or simulator that did it. I also wanted a monthly PDF to file with my accounts that shows the health of the company at a glance: the month's figures, reserves, cash and current account. The transaction details and receipts already come from a Qonto export; what was missing was that overview. So I built Ventil.

## Preview

<p align="center"><img src="docs/screenshots/month-flow.gif" width="800" alt="The month in three steps: enter revenue, expenses and pay, tick the transfers to the TVA, URSSAF and IS + CFE pockets, then close with the month's PDF"></p>

<p align="center"><sub>A month in three steps: <b>Saisir</b> (enter) the figures, <b>Virer</b> (transfer) to the pockets, <b>Clôturer</b> (close) with the month's PDF. Fictional data.</sub></p>

<p align="center"><img src="docs/screenshots/bank-import.gif" width="800" alt="Qonto transaction import: lines to check, filling the form, saving the month, transfers to the pockets, then ZIP export"></p>

<p align="center"><sub>Importing transactions from Qonto (API or CSV export; a fictional CSV here): the lines to check, filling the form, the transfers to the pockets, then the month's ZIP (PDF, FEC and receipts).</sub></p>

<table>
  <tr>
    <td><a href="docs/screenshots/month-light.png"><img src="docs/screenshots/month-light.png" width="400" alt="Month page: the three pockets and the available cash"></a></td>
    <td><a href="docs/screenshots/month-dark.png"><img src="docs/screenshots/month-dark.png" width="400" alt="Month page in dark theme"></a></td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/history.png"><img src="docs/screenshots/history.png" width="400" alt="Monthly history with running totals"></a></td>
    <td><a href="docs/screenshots/plan.png"><img src="docs/screenshots/plan.png" width="400" alt="Planning: setup health check and calendar of due dates"></a></td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/forecast.png"><img src="docs/screenshots/forecast.png" width="400" alt="Cash forecast and invoices to collect"></a></td>
    <td><a href="docs/screenshots/monthly-pdf-1.png"><img src="docs/screenshots/monthly-pdf-1.png" width="400" alt="Monthly PDF statement: the month's figures and transfers to the pockets"></a></td>
  </tr>
</table>

*Fictional demo data. Click to enlarge.*

## What it does

- **The month.** I enter the revenue collected, the expenses and my net pay (or import them from Qonto). Ventil computes the three transfers to the sub-accounts, with the amount and the label to copy, and what is left to spend. Contributions to and repayments of the partner's current account, fixed assets and other cash movements are taken into account.
- **The history.** Each month is saved with the settings of the time. It shows running totals, the URSSAF provisioned against the direct debits (to pay next year's adjustment), the change log and a CSV export.
- **Planning.** The next TVA, URSSAF, IS and CFE due dates and whether the pockets will cover them, a year-end projection, invoices to collect, a cash forecast and a pay versus dividends simulator ([docs/PLANNING.md](docs/PLANNING.md), in French).
- **The monthly statement.** A PDF to file every month: the month's figures, transfers to the pockets, cash, VAT by rate, current account and the transaction details (with the Qonto receipts if wanted). Plus an Excel or PDF file for the year for your accountant, with the chart-of-accounts code of each line, and an FEC export (bank journal) that accounting software can import.
- **Several companies.** SARL, EURL, SAS, SASU and SCI, under corporate tax (IS) or income tax (IR), each with its own figures ([docs/COMPANIES.md](docs/COMPANIES.md), in French).
- The rest: encrypted database backed up every day, password, dark theme, and it works on a phone.

## Install with Docker

```bash
git clone https://github.com/indiecritical-lab/ventil.git
cd ventil
cp .env.example .env
# Replace the three example secrets (APP_PASSWORD, SESSION_SECRET, VENTIL_ENCRYPTION_KEY); for the two keys: openssl rand -hex 32
docker compose up -d --build
```

Then open http://localhost:3000 and sign in.

Each release is also published as a ready-made image for amd64 and arm64: `ghcr.io/indiecritical-lab/ventil:1`. To use it, replace the `build: .` and `pull_policy: build` lines of `docker-compose.yml` with `image: ghcr.io/indiecritical-lab/ventil:1`.

All data lives in the `./data` folder: the `ventil.db` database, the daily copies in `backups/`, the receipts (from Qonto and added by hand) in `receipts/`, and `.ventil-key` if you did not set a key. That is the folder to back up.

To update:

```bash
git pull
docker compose up -d --build
```

The image is built locally (Node 26). The container starts as root just long enough to give the data folder to `PUID:PGID`, then runs the server as that user.

## Configuration

In `.env` next to `docker-compose.yml`, or in your deployment tool.

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_PASSWORD` | *(required by compose)* | Password or PIN for the sign-in screen. Outside Docker, an empty value turns sign-in off: for local development only. |
| `SESSION_SECRET` | *(empty)* | Signs the session cookie. Changing it, or `APP_PASSWORD`, signs every session out. |
| `VENTIL_ENCRYPTION_KEY` | *(empty)* | Encrypts the database, its daily copies and the Qonto API keys. Use a long random string (`openssl rand -hex 32`) and **keep a copy off the server**: without it, the database and backups cannot be read. If empty, `SESSION_SECRET` is used, otherwise a random key written to `<data folder>/.ventil-key`, next to the database (less protective). |
| `COOKIE_SECURE` | auto | `true` or `false` forces the cookie's `Secure` attribute. In auto mode it follows the request protocol, `X-Forwarded-Proto` included. |
| `VENTIL_PORT` | `3000` | Host port published by `docker-compose.yml`. |
| `VENTIL_DATA_DIR` | `./data` | Host folder mounted on `/app/data`. An absolute path keeps the data elsewhere. |
| `BACKUP_KEEP` | `30` | Number of daily copies kept. `0` turns the automatic copy off. |
| `PUID` / `PGID` | `1000` | User and group of the server in the container. |
| `DATABASE_PATH` | `./data/ventil.db` | SQLite file. The compose file sets it to `/app/data/ventil.db`. |
| `BACKUP_DIR` | `<data folder>/backups` | Where the daily copies go. |
| `RECEIPTS_DIR` | `<data folder>/receipts` | Where the Qonto receipts downloaded for the monthly statement go. |

A session lasts 30 days. After 10 wrong passwords from one IP (or 30 in total) within 15 minutes, sign-in is blocked until those 15 minutes are over. If Ventil is reachable from the internet, use a real passphrase rather than a PIN.

## Behind a reverse proxy

Ventil serves plain HTTP on port 3000: HTTPS is handled by the proxy. The proxy must pass `Host`, `X-Forwarded-Proto` and `X-Forwarded-For`, which redirects and the cookie depend on. Ventil must sit at the root of a domain or subdomain, not under a sub-path.

```caddy
ventil.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

```nginx
server {
    server_name ventil.example.com;
    listen 443 ssl;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

The sign-in limit reads the last address of `X-Forwarded-For`, the one the proxy adds: do not put the container directly on the internet without a proxy in front. If the proxy runs on the same machine, publish the port on localhost only (`"127.0.0.1:3000:3000"`).

## Qonto

Optional: without Qonto, you type the figures in by hand.

- **API.** Create a key in Qonto (*Integrations & partnerships › API key*) and enter it in *Paramètres › Clés API Qonto* (Settings › Qonto API keys), for each company. Ventil only reads: `GET /v2/organization` and `GET /v2/transactions`, from the server. The key is stored encrypted and never goes back to the browser.
- **CSV.** Make a *full data export* in Qonto and open the file from the import panel. It is read in the browser, not sent to the server.

Ventil suggests a classification for each transaction (income, expense or excluded) and puts the ones to check at the top: transfers between your accounts, URSSAF and taxes, pay, loans, capital, refunds, missing VAT. Nothing is saved until you save the month.

**Receipts added by hand.** A CSV brings no receipts from Qonto: in the line review (during the import, or later with "Review the N imported lines"), each line's *+ Add* button attaches an invoice or receipt (PDF, JPEG or PNG, 10 MB at most). They are kept in the data folder's `receipts/manual/` and go into the month PDF and ZIP like Qonto's.

## Security

- A single password (`APP_PASSWORD`), with a sign-in limit: 10 per address and 30 in total per quarter of an hour, counted as they arrive. A browser that has signed in once keeps its own attempts, even if someone else is blocking the form. Prefer a real passphrase to a PIN. The session cookie is signed, `HttpOnly` and `SameSite=Lax`. Signing out ends the session for good, and *Settings › Sign out all devices* closes every session. Changes coming from another site are refused, and the app cannot be shown in a frame.
- **The database is encrypted** with SQLCipher (AES-256, SQLCipher 4 format), journal and daily copies included: without the key, a copy of the file cannot be read. A plain database from an earlier version is encrypted on first start. Old daily copies stay plain: delete them.
- The key is `VENTIL_ENCRYPTION_KEY`. Keep it outside the data folder, and a copy in a password manager. Without it, the key is written to `.ventil-key` next to the database, and a copy of the folder is enough to read everything: the health check warns you. If you change the key, keep the old one available on first start: Ventil then re-encrypts the database with the new one.
- The Qonto API keys are encrypted a second time (AES-256-GCM) and never go back to the browser.
- Files in the data folder can only be read by the server's user.
- A strict Content Security Policy: only Ventil's own scripts run (with a per-request nonce), and the page cannot connect to any other site.
- The container runs read-only, with no Linux capability for the server and `no-new-privileges`. The application files belong to root: the server cannot change them.
- To open the database with another tool (DB Browser for SQLite in SQLCipher 4 mode, `sqlcipher`), get its passphrase with: `node -e "const c=require('crypto');const k=c.hkdfSync('sha256',process.argv[1],'ventil','ventil secrets v1',32);console.log(Buffer.from(c.hkdfSync('sha256',Buffer.from(k),'','ventil database',32)).toString('base64url'))" "$VENTIL_ENCRYPTION_KEY"`.
- Encryption does not protect against a compromised server: whoever controls the machine can read the data.
- What is up to you: HTTPS and the `Strict-Transport-Security` header on the reverse proxy, not publishing port 3000 directly on the internet, a long password, and keeping Ventil and the host up to date. To go further, keep Ventil behind a VPN or an authenticated access (Tailscale, Authelia, Cloudflare Access…).

The project's security practices are checked continuously: CodeQL and OpenSSF Scorecard on every change, Dependabot for dependencies, and the OpenSSF Best Practices badge above. Each release publishes a Docker image with a signed provenance, and a source archive with its SLSA level 3 provenance (`.intoto.jsonl` file), which you can check with `slsa-verifier verify-artifact ventil-X.Y.Z.tar.gz --provenance-path ventil-X.Y.Z.tar.gz.intoto.jsonl --source-uri github.com/indiecritical-lab/ventil`.

If you find a vulnerability, report it privately with the *Report a vulnerability* button in the Security tab (see [SECURITY.md](SECURITY.md)), never in a public issue.

## Backups and restore

One copy a day in `backups/`: Ventil checks at start and then every hour, and writes it if missing (with `VACUUM INTO`, so encrypted with the same key). The Planning page shows the latest copy, with a *Back up now* button and a download link.

To restore: Planning › Backups and exports › **Restore a backup**, then pick the `.db` file. It works on a fresh install too (link under the empty history). Ventil checks the file, keeps a copy of the current database (`ventil-YYYY-MM-DD-avant-restauration-HHMMSS.db`), then replaces all data, every company included. If the copy comes from an install with another key, enter its `VENTIL_ENCRYPTION_KEY` (or its `SESSION_SECRET`, or the content of its `.ventil-key`): it also reads the Qonto API keys back. The file can be 10 MB at most. Receipts (`receipts/`) are not in the copy: copy that folder separately.

By hand: stop the container, replace `ventil.db` with the copy (and delete `ventil.db-wal` and `ventil.db-shm` if they exist), then restart. You need the key the copy was made with.

`GET /api/health` answers `{"ok":true}` without signing in; the Docker `HEALTHCHECK` uses it.

## Development

```bash
npm install
npm run dev      # http://localhost:3000; without APP_PASSWORD, no sign-in screen
npm test         # vitest
npm run lint     # ESLint
npm run typecheck
npm run format   # Prettier
```

Next.js (App Router), React, Tailwind CSS, encrypted SQLite through better-sqlite3-multiple-ciphers, pdf-lib and ExcelJS. `PDF_OUT=/tmp/ventil npm test` keeps the PDFs the tests generate, so you can look at them.

```
src/
  app/                 pages and API routes
  components/          month page, Planning page, settings, layout, shared UI
  lib/
    pockets/           the monthly split (pure functions)
    planning/          balances, projection, due dates, forecast, simulator (pure functions)
    bank/              Qonto API client, CSV reader, transaction import, receipts
    export/            CSV, Excel and PDF files
    server/            database, current company, authentication, backups, health check
    i18n/              French and English texts
  proxy.ts             password check
docs/                  calculation details (in French)
```

To contribute, read [CONTRIBUTING.md](CONTRIBUTING.md) (French, with an English summary; contributions in English are welcome).

One thing to know before touching the code: every query on a company's data goes through `cid()` (`src/lib/server/scope.ts`). API routes are wrapped by `scoped()` and pages by `withCompany()`, in `src/lib/server/request.ts`.

## How the amounts are computed

- **TVA pocket** = VAT collected − deductible VAT.
- **URSSAF pocket** = net pay × reserve rate (about 45 %, 30 % in the first year with ACRE), never below the annual minimum contributions spread over the months.
- **IS + CFE pocket** = corporate tax on (revenue excl. VAT − expenses excl. VAT − net pay − URSSAF provision), at the reduced rate up to the threshold then the standard rate, plus the monthly CFE provision.
- **Available** = cash in − cash out − net pay − the three transfers.

The details, assumptions and sources are in [docs/MATH.md](docs/MATH.md) (in French).

## Licence

[GNU AGPL v3.0](LICENSE). You may use, change and share it. If you offer a modified version to other people as an online service, share its code too.
