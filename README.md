# Sale Watch

A personal, free tool that checks clothing brands a few times a day and tells you when a sale starts,
when new items go on sale, or when the price of an item you starred drops.

- **Checker** (`checker/`): a small Node script, no packages to install. It reads each brand's public product feed, compares it with the last check, and writes the result to `site/data/`.
- **Website** (`site/`): a plain HTML dashboard. Sales, starred items, alerts, brands, settings.
- **Phone app** (`mobile/`): the same dashboard as an Android app. Phone notifications come through the free ntfy app.
- **Schedule** (`.github/workflows/check.yml`): GitHub runs the checker four times a day and publishes the website.

Everything here is free. Nothing needs a card.

## How it works

```
GitHub Actions (4 times a day)          or your own PC (Task Scheduler)
        │
        ▼
checker/check.mjs ──► brand feeds (/products.json, robots.txt checked first)
        │
        ├─► site/data/sales.json, tracked.json, alerts.json   (saved in the repo = the database)
        ├─► ntfy.sh ──► notification on your phone
        └─► GitHub Pages ──► website, and the phone app reads the same data
```

The brand list (`site/data/brands.json`) and your starred items (`watchlist.json`) are edited from the dashboard.
The dashboard saves them to your GitHub repo with a token that stays on your device.

### What gives an alert

| Alert | When |
|---|---|
| Sale started | a brand had nothing on sale at the last check and has now |
| New items on sale | 3 or more items are newly on sale (change with `SALEWATCH_MIN_NEW_ITEMS`) |
| Deeper discounts | the biggest discount of a brand went up by 10 points or more |
| Price drop | a starred item costs less than at the last check |
| Back in stock | a starred item was sold out and is available again |

The first check of a brand sends one summary and no more, so adding a brand does not flood your phone.

### Being polite to the brand sites

- One request at a time per site, 2.5 seconds apart, four checks a day.
- `robots.txt` is read first and obeyed; a path it blocks is not fetched.
- If a site says "too many requests", the checker waits as long as the site asks, then gives up on that brand until the next check and keeps the old data.
- It sends an honest name: `sale-watch/1.0 (personal sale checker, a few visits a day)`.
- I could not read each brand's terms of use for you. The feed is the same public data their own shop page loads, but if a brand asks you not to read it automatically, remove that brand.

## Try it on your computer first (5 minutes)

Needs Node 20 or newer.

```powershell
cd C:\Projects\sale-watch
npm run check
npm run serve
```

Then open http://localhost:4173. In this local mode you can add and remove brands and star items with no GitHub account at all.

For phone alerts from a local check, create a file named `.env` next to `package.json` with one line: `NTFY_TOPIC=your-topic-name` and run `npm run check:publish`.

## Set it up online (about 15 minutes, one time)

You need two things: a GitHub account (you have one) and the ntfy app on your phone.

### 1. Phone notifications

1. Install **ntfy** from the Play Store or App Store. No account is needed.
2. Pick a long private topic name, for example `sales-` followed by 20 random letters. Anyone who knows the name can read the alerts, so do not use a short one.
3. In ntfy tap **+**, type the topic name, and subscribe.

### 2. Put the project on GitHub

1. On github.com create a new repo named `sale-watch`. **Public** is needed for the free website (see "Costs and limits"). Do not add a README there.
2. The project folder is already a git repo with one saved commit. In PowerShell:

```powershell
cd C:\Projects\sale-watch
git remote add origin https://github.com/YOUR-NAME/sale-watch.git
git push -u origin main
```

### 3. Turn on the website and the schedule

1. Repo → **Settings → Pages** → Source: **GitHub Actions**.
2. Repo → **Settings → Secrets and variables → Actions → New repository secret**: name `NTFY_TOPIC`, value your topic name.
3. Repo → **Actions** → "Check sales" → **Run workflow**. After a few minutes the website is at `https://YOUR-NAME.github.io/sale-watch/`.

From now on it runs by itself at about 9 AM, 1 PM, 6 PM and 10 PM Pakistan time.

### 4. Let the dashboard make changes

Viewing needs nothing. To add or remove brands, star items, or press "Check all brands now":

1. GitHub → your photo → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Repository access: **Only select repositories** → `sale-watch`.
3. Permissions: **Contents: Read and write**, **Actions: Read and write**. Nothing else.
4. Copy the token, open the dashboard → **Settings**, paste it, Save. Do this once on each device.

The token is stored only in that browser or app. It can change this one repo and nothing else. Never put it in a file in the repo.

## Phone app

**Android (free):**

```powershell
cd C:\Projects\sale-watch\mobile
npm install
npx cap add android
npm run apk
```

The app file appears in `mobile/dist/android/`. Copy it to your phone, open it, and allow "install from this source". Before building, you can put your repo name in `site/config.js` so the app needs no typing; otherwise open the app → Settings and enter `YOUR-NAME/sale-watch` once. The build needs Android Studio's SDK and a JDK 21 (both are already on this PC).

**iPhone:** putting your own app on an iPhone needs Apple's paid developer account (USD 99 a year). The free way: open the website in Safari → Share → **Add to Home Screen**. It opens full screen like an app, and ntfy has an iPhone app for the notifications.

**Notifications** on both phones arrive through the ntfy app, not through Sale Watch itself. Building push into the app would need a Firebase project and a server to send from; ntfy does the same job with no setup. Tapping an alert opens the product or brand page.

## If GitHub's servers get blocked by a brand

Some shops refuse visits from data-centre addresses. If the Brands tab shows "check failed" for most brands after a GitHub run, run the checker from your PC instead (your home connection is treated like a normal visitor):

1. Repo → Settings → Secrets and variables → Actions → **Variables** → add `RUN_CHECKS_HERE` = `false`. GitHub then only publishes the website.
2. Create `.env` with `NTFY_TOPIC=your-topic-name`.
3. Add a Windows scheduled task (runs every 6 hours while the PC is on):

```powershell
schtasks /Create /TN "Sale Watch" /SC HOURLY /MO 6 /TR "cmd /c cd /d C:\Projects\sale-watch && npm run check:publish"
```

## Costs and limits

| Service | Free allowance | What to watch |
|---|---|---|
| GitHub Actions | unlimited minutes on a public repo; 2,000 minutes a month on a private one | a run takes about 15 minutes with the starter brands, so 4 a day fits a private repo too |
| GitHub Pages | free on public repos | on a **private** repo Pages needs GitHub Pro (paid). Public means anyone with the link can see the brand list and sale items, nothing personal |
| GitHub schedule | free | start times can be 5 to 30 minutes late; GitHub pauses schedules in a repo with no activity for 60 days (the data commits count as activity; if it ever pauses, press "Run workflow" once) |
| ntfy.sh | 250 messages a day | the checker sends at most 9 per run |
| Repo size | soft limit 1 GB | each check adds a commit; after a year or two, if the repo gets large, delete it and push a fresh copy |

Nothing in this project requires a paid service. The only paid things mentioned are optional: a private repo with Pages (GitHub Pro) and a real iPhone app (Apple developer account).

## Brands

Works with shops on Shopify, which covers most Pakistani clothing brands. The starter list is in `site/data/brands.json`.
A brand on another shop system shows "check failed" in the Brands tab. Leisure Club is one that does not work: its feed is empty. To support one, add a reader next to `checker/lib/shopify.mjs` that returns the same rows (`id, handle, title, price, was, off, img, available`).

Some brands show their site from one address and keep the shop on another (Cougar does). For those, put the shop address in "Feed address" under "More options" when adding the brand.

## Settings for the checker

Set as environment variables (in the workflow file, or in `.env` for local runs).

| Name | Default | Meaning |
|---|---|---|
| `NTFY_TOPIC` | none | your ntfy topic; without it no notification is sent |
| `NTFY_SERVER` | `https://ntfy.sh` | change if you host ntfy yourself |
| `SALEWATCH_DELAY_MS` | `2500` | pause between requests to one site |
| `SALEWATCH_MAX_PAGES` | `100` | 250 products a page. Shopify stops at 25,000 products; for a bigger shop, watch only its sale collection |
| `SALEWATCH_MIN_NEW_ITEMS` | `3` | how many newly discounted items make a "new items" alert |
| `SALEWATCH_MIN_DISCOUNT` | `10` | discounts smaller than this percent are ignored |

## Project layout

```
sale-watch/
├─ checker/
│  ├─ check.mjs            the scheduled job
│  ├─ lib/http.mjs         slow, polite requests
│  ├─ lib/robots.mjs       robots.txt reader
│  ├─ lib/shopify.mjs      product feed reader
│  ├─ lib/diff.mjs         decides what is an alert
│  ├─ lib/notify.mjs       sends to ntfy
│  └─ test/logic.test.mjs  npm test
├─ site/                   the website (and the app's screens)
│  ├─ index.html, app.js, style.css, config.js, manifest.webmanifest, icons
│  └─ data/                brands.json, watchlist.json, sales.json, tracked.json, alerts.json
├─ scripts/
│  ├─ serve.mjs            local dashboard on port 4173
│  └─ check-and-publish.mjs  local check + push
├─ mobile/                 Android app (Capacitor)
└─ .github/workflows/check.yml
```
