# acheva-verify

The public document verifier behind **verify.acheva.app**.

Someone holding a printed Acheva result sheet, academic record or payment
receipt scans its QR code — or types its serial — and sees the document exactly
as Acheva issued it, so they can compare it against the paper in their hand.
Four kinds, four renderers in `app.js`: `RESULT_SHEET`, `TRANSCRIPT`,
`RECEIPT` (2026-11-11 — one serial per payment; never shows the payer's email)
and `DVC_SHEET` (2026-12-09 — a Semester, Omitted, Degree or Corrected Result
on its way to the DVC or approved by them; one serial per download, printed on
every page of twenty students). A DVC sheet that is not yet approved says so
in the verdict, above the table: "This copy is not the official result."

```bash
npm run dev                      # → http://localhost:4500
PORT=5000 npm run dev
```

No install, no build, no dependencies. Edit `config.js` to point at an API.

## Why it is plain HTML

This is one screen that people open from a phone camera, usually on mobile
data, usually once. A framework runtime would cost more than the entire page:

| | gzipped |
|---|---|
| React + Vite + Tailwind (first attempt) | 64 kB |
| **This** | **7 kB** |

It also has no dependency tree to patch, and deploys by copying four files onto
any static host.

## How it fits together

1. Downloading a result from the staff portal calls
   `POST /results/:id/sheet/issue`, which mints a serial and stores a snapshot
   of exactly what that copy said.
2. The serial and a QR pointing at `verify.acheva.app/<serial>` are printed on
   the document.
3. This page calls `GET /verify/:serial` — **public, no account, no key** —
   and renders the snapshot.

## Going live at verify.acheva.app

Two separate jobs: host the files, then point the subdomain at the host.

`acheva.app` runs on **Namecheap BasicDNS** (`dns1/dns2.registrar-servers.com`)
and the landing page is already on **Vercel** — so Namecheap is only needed for
one CNAME record.

1. **Deploy as its OWN Vercel project.** Not a path on the landing-page
   project: that one would serve the landing page at this subdomain. From this
   folder, `npx vercel`. Framework preset **Other**, no build command, output
   directory `.` — `vercel.json` here already supplies the deep-link rewrite
   and the security headers.
2. **Add the domain** in that project → Settings → Domains → `verify.acheva.app`.
   Vercel prints the CNAME target it wants.
3. **In Namecheap** → Domain List → acheva.app → Advanced DNS → Add New Record:
   `CNAME` · Host `verify` · Value = the target from step 2 · TTL Automatic.
4. **Redeploy the API.** `GET /verify/:serial` must exist on the deployed
   backend — check with
   `curl -o /dev/null -w '%{http_code}' https://<api>/verify/ACV-0000-0000-0000`,
   which must return **200** (the endpoint answers `NOT_FOUND` in the body, never
   with a 404 status). A 404 means the verification-portal module is not on that
   deployment yet.
5. **Set `VERIFY_PORTAL_URL=https://verify.acheva.app`** on the API, so minted
   serials encode the live address. It defaults to that value, but a default is
   a poor place for the address printed on paper.

Do steps 4 and 5 before or with step 3. A live page in front of an API without
the route reports "could not check this serial" for every genuine document,
which is worse than the subdomain simply not resolving yet.

**`.app` is on the HSTS preload list** — the browser refuses plain HTTP for it
entirely. The host supplies the certificate automatically, but it also means
the API must be HTTPS or the fetch is blocked as mixed content. `config.js`
picks the API by hostname so a deploy cannot accidentally ship pointing at
localhost.

## Things worth knowing before changing it

- **It renders the SNAPSHOT, not the live record.** A sheet printed before a
  moderation must still verify against itself. When the record has since
  changed, the API sets `supersededByNewerRecord` and the page says so.
- **"Genuine" is never the whole answer.** A serial proves Acheva issued the
  document; it cannot prove the paper was not altered afterwards. Every genuine
  verdict therefore asks the reader to compare the two, and the sheet is laid
  out in the printed order so that comparison is easy. Do not reduce this page
  to a green tick.
- **A network failure is reported as "could not check", never "not genuine".**
  Telling someone their document is fake because their connection dropped would
  be worse than saying nothing.
- The unknown-serial message points at `O`, `I` and `L` first: those never
  appear in a real serial, so reading one almost always means a misread.
- Every value is rendered with `textContent`, never by building HTML strings —
  no interpolation means nothing to escape wrong.
- **Deep links need a rewrite.** `_redirects` (Netlify) and `vercel.json` are
  included; for nginx use `try_files $uri /index.html`. `?s=SERIAL` and
  `#SERIAL` are accepted as fallbacks on hosts without one.
- `noindex, nofollow` — a crawler walking serials is precisely what we do not
  want.
- **The page speaks in the issuer's name** (2026-12-24). A document from a
  white-label partner's university is the partner's, not Acheva's: the API
  answers `issuer {name, primary, onPrimary, logoUrl, isAcheva}` with each
  serial, and `applyIssuer` puts that name at the top (its logo when it has
  one), in the tab title, in every `[data-issuer]` span and in the verdict,
  and sets `--brand`, `--brand-dark` and `--brand-tint` from its colour.
  A serial nobody issued, an error, or an older API without `issuer` shows
  Acheva's own page. **Write any new colour as one of those variables** (or
  a `color-mix` of `--brand`, after a literal fallback), and any sentence
  that names the issuer with `issuerName()`, never "Acheva". The address
  stays verify.acheva.app for everyone.
- Nothing is heavier than weight 500 (Acheva's rule); browsers draw headings
  and table heads at 700 unless told otherwise.
- `npm run test:verify-brand-ui` in `Acheva-WEB-UI` serves this folder on
  :4510 and checks a partner's receipt, an Acheva receipt, an unknown serial
  and a phone against a test API (`VB_API`, default :3100).

## Phones (2026-12-26)

The page is built to feel like an app when opened from a phone camera:
`manifest.webmanifest` (standalone, so it can be added to a home screen and
later wrapped as an app), `theme-color`, `viewport-fit=cover` with safe-area
padding, no rubber-band scroll, taps without the double-tap delay, and under
40rem one column where the serial box and Verify span the screen at 48 px.
The record's table still scrolls sideways inside itself, with a line saying so.
