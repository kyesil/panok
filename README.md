<img src="brand/icon/icon-1024.png" alt="" width="96">

# Panok

Panok is where a team follows its own work: client visits, presentations, on-site measurements, software jobs, phone calls. Boards work like Trello, and every card also answers who the institution is, whom to call and where to go.

Live at [panok.ewaverim.com](https://panok.ewaverim.com). Accounts are by invitation. The interface is in Turkish and English.

## What it does

- Boards with editable columns, drag and drop, labels, checklists, comments and files
- One list of all cards across boards, a calendar, and reminders by notification, email and phone
- Institutions and their contacts, with one-tap calls and directions from a card
- Workspaces with roles, invitations and per-workspace API keys
- Questions about the work, answered in the app (Claude, OpenAI or Hugging Face key) or from any MCP client
- Android and iOS app that can be signed in to several servers at once
- Administration for whoever runs the server: accounts and passwords, reports and blocks, statistics, recent events and errors

## Repository

| Folder | Contents |
| --- | --- |
| `web/` | Vite, React and Hono: public page at `/`, app at `/ui/`, API at `/api/`, MCP at `/api/mcp` |
| `mobile/` | Flutter app, `dev.yesil.panok` |
| `brand/` | Logo, icon and the scripts that produce them |
| `deploy/` | Scripts for the live server |
| `docs/` | [Architecture](docs/ARCHITECTURE.md) |

Design rules are in [DESIGN.md](DESIGN.md), product decisions in [PRODUCT.md](PRODUCT.md).

## Run it locally

You need Node 22 or later, pnpm and Docker.

```sh
cd web
pnpm install
cp .env.example .env     # fill in APP_SECRET, ADMIN_EMAIL and ADMIN_PASSWORD
pnpm db:up               # Postgres; its data stays outside the repository, in ../data/pgdata
pnpm db:setup            # creates the tables and the first administrator
pnpm db:demo             # optional sample data
pnpm dev                 # http://localhost:4321
```

`OPERATOR_NAME` and `OPERATOR_EMAIL` are shown on the privacy page (`/privacy`): who runs the server and where to write. If you change what is stored or where it is sent, change `web/src/lib/privacy.ts` too.

Without `RESEND_API_KEY`, emails are written to the server log. Files go to `../data/uploads` by default.

Checks: `pnpm check` and `pnpm test`. The tests need a running database.

## Deploy

### Any server

`pnpm build && pnpm db:setup && pnpm start`. The server listens on `127.0.0.1:4321`; change that with `HOST` and `PORT`. It sends reminders by itself.

After `pnpm build`, the `dist/` folder is complete and needs no `node_modules`. Inside it, `node server/setup.mjs && node server/node.mjs` prepares the database and starts the site.

### Dokap

The live site runs as the `panok` instance of Dokap, our own server panel: its `web-app` template plus a PostgreSQL 18 of its own. To publish a new version, from `web/`:

```sh
pnpm build
node --env-file=<file with DOKAP_URL and DOKAP_TOKEN> ../deploy/dokap/publish.mjs
```

Dokap takes a backup, switches to the new version, and returns to the old one if the new one does not start. Database changes are applied at startup.

- **Settings** are the instance's environment variables in Dokap. A change takes effect once it is applied there.
- **Data:** files are in the instance's `data/uploads`, the database in the Docker volume `panok_db`. Backups hold both, the database as `data/db.dump`.
- **From scratch:** create a `web-app` instance with `kind=node`, `port=3000`, `data_path=/app/data` and `START_COMMAND=node server/setup.mjs && exec node server/node.mjs`. Copy `deploy/dokap` to the server and run `sh install.sh`, which adds the database and the backup scripts. Apply the instance in Dokap, then publish the first version.

### Vercel and Neon

1. Create a Vercel project with `web` as its root folder.
2. Set `PGURL` (Neon's **pooled** address), `APP_SECRET`, `APP_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `RESEND_API_KEY`, `MAIL_FROM`, `STORAGE_DRIVER=s3` with the `S3_*` values, and `CRON_SECRET`.
3. Deploy. The build creates the tables and the first administrator.

- **Keep `APP_SECRET` unchanged.** Saved AI provider keys cannot be read with another one.
- **The S3 bucket needs CORS,** because browsers upload to it directly: allow `PUT` and `GET` from your address, with all headers.
- **Reminders:** `vercel.json` runs them once a day, the most Vercel's free plan allows. For reminders on time, set `schedule` to `* * * * *` on the Pro plan, or call `GET /api/cron/run` every minute from elsewhere with the header `Authorization: Bearer <CRON_SECRET>`.

## AI

- **In the app:** add one or more providers: OpenAI, Claude, OpenRouter, Hugging Face, Gemini and others, a local server such as Ollama or LM Studio, or any OpenAI-compatible address. An administrator adds them for every workspace under Administration › AI, where the rules the assistant keeps to are also edited; a workspace admin can add a separate key under Settings › AI. Then use "Ask Panok" or mention `@Panok` in a comment. Answers read cards and the text inside files, and change nothing.
- **With a ChatGPT plan:** each person can connect their own under Profile. It is on when Panok runs on localhost; elsewhere `CHATGPT_PLAN=true` turns it on. Read OpenAI's terms for apps on a remote server first.
- **From outside (MCP):** create a `pnk_…` key under Settings › API and MCP.

```sh
claude mcp add --transport http panok https://panok.ewaverim.com/api/mcp --header "Authorization: Bearer pnk_…"
```

## Mobile app

```sh
cd mobile
flutter pub get
flutter run --dart-define=PANOK_SERVER=http://10.0.2.2:4321   # local server from the emulator
flutter build appbundle --dart-define-from-file=firebase.json
```

The app works without an account: cards stay on the phone. After signing in they move to the account as a workspace of their own, and from then on everything is synced. Changes made without a connection are sent when it returns.

The default server is `https://panok.ewaverim.com`. Press and hold the logo on the sign-in screen to enter another address.

Texts are shared with the web app. After changing `web/src/ui/strings.ts`, run `node scripts/mobile-strings.ts` in `web/`.

`test/server_test.dart` does the same work on the phone and on a running server and compares every answer. It is skipped unless `PANOK_TEST_SERVER` and `PANOK_TEST_TOKEN` (a session token of a person made for this) are set.

**Android signing.** Without `mobile/android/key.properties`, releases are signed with the debug key and stores reject them. Neither this file nor the key store belongs in the repository. Its contents:

```properties
storeFile=panok.jks
storePassword=…
keyAlias=panok
keyPassword=…
```

**Phone notifications.** Create a Firebase project and add an Android and an iOS app with the ID `dev.yesil.panok`.

- Server: put the service account JSON in `FCM_SERVICE_ACCOUNT`.
- App: put `FIREBASE_PROJECT_ID`, `FIREBASE_SENDER_ID`, `FIREBASE_ANDROID_API_KEY`, `FIREBASE_ANDROID_APP_ID`, `FIREBASE_IOS_API_KEY` and `FIREBASE_IOS_APP_ID` in `mobile/firebase.json`.
- iOS: upload an APNs key to Firebase.

**iOS.** The code and permissions are in place, but it has not been built yet, since that needs a Mac: run `flutter build ipa` and choose your team in Xcode.

**Opening card links in the app** needs `ANDROID_CERT_SHA256` and `APPLE_TEAM_ID` on the server.

## Logo and icon

`python brand/make_icons.py` produces every icon size from `brand/source/icon-astra.png`. `python brand/make_logo.py` produces the logos in `brand/logo/`.

## License

[GNU General Public License v3.0](LICENSE). The Mona Sans font is under the [SIL Open Font License](mobile/assets/fonts/OFL.txt).
