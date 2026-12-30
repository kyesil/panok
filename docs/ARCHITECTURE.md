# Panok architecture

Describes what is built.

## Layout
```
panokW/
  data/pgdata, data/uploads   outside the repo, bind-mounted
  panok/
    web/     Vite + React + Hono: landing page, /ui, /api, /api/mcp
    mobile/  Flutter app dev.yesil.panok
    brand/ docs/ docker-compose.yml
```

## Web
- One Hono app (`src/server/app.ts`) answers everything. Vite passes requests to it while developing (`vite.config.ts`), `src/server/node.ts` runs it on an ordinary server, `src/server/vercel.ts` is the same app as a Vercel function.
- `vite build` makes `dist/client` (hashed files) and `dist/server` (bundled with its libraries, needs no `node_modules`). With `VERCEL` set it also writes `.vercel/output` in the Build Output API format.
- `src/pages` draws HTML on the server with React: the landing page, sign-in, password reset and invitations, in the visitor's language. Only the forms are continued in the browser (`src/client/auth.tsx`); the landing page needs one small script.
- `/ui/*` is one empty page that starts a React app routed in the browser (wouter, TanStack Query, pragmatic-drag-and-drop, Tailwind 4, daisyUI 5, `lucide`).
- `/api/*` is one Hono app (`src/server/api/index.ts`) with zod validation. Web, phone and MCP use the same services in `src/server/services`.
- Words live in `src/ui/strings.ts` (tr, en); `scripts/mobile-strings.ts` writes the phone's copy.

## Accounts
- scrypt password hashes; random tokens stored only as SHA-256. Web: httpOnly SameSite=Lax cookie and an Origin check on changes. Phone: the same kind of token as Bearer. API keys `pnk_…`: hashed, one workspace, read or write, optional expiry.
- Invite only unless `ALLOW_SIGNUP=true`. The first administrator comes from the environment, through `pnpm db:setup`.
- Rate limits are rows in Postgres, so they hold across serverless instances.

## Data
Postgres through Drizzle and `PGURL`. Schema: `src/server/db/schema.ts`; migrations: `web/drizzle`.
- Every change to a workspace goes through `mutate()` (`services/mutation.ts`): one transaction that checks membership, writes the change, its activity, its notifications and a row in the workspace's change log.
- Column and card order are fractional index strings.
- A column has a kind: normal, done or cancelled. Entering a done column completes the card, leaving it reopens the card.
- Names sort by the Turkish alphabet (ICU `tr-x-icu`).

## Staying current
Clients ask `GET /api/w/:ws/sync?since=<seq>` every few seconds while visible and fetch again only what changed. Moves and edits show at once and go back, with a message, when the server refuses them.

## Files
`STORAGE_DRIVER=s3|local`, same steps for the client: announce, `PUT` to the returned address, confirm. With S3 the file goes straight to the bucket, which avoids Vercel's body limit. Downloads are checked by the API first. Deleted files wait in `trashed_files` until the storage confirms. A file belongs to a card or only to the workspace. The text of PDF, Office and plain text files is kept beside the row (`server/text.ts`), for the search and the assistant.

## Notifications and reminders
A notification row is also the outbox: `dispatchOutbox()` sends its e-mail (Resend) and push (FCM HTTP v1), and tries again after a failure. A tap opens the card on the right server and account.

Reminders and cleaning run in `services/reminders.ts`:
- A server that keeps running does it itself, every 60 seconds.
- On Vercel nothing keeps running, so `/api/cron/run` (Bearer `CRON_SECRET`) has to be called. `vercel.json` does so once a day, the most the Hobby plan allows. Timely reminders need Pro or an outside scheduler.

## AI
One registry of tools (`server/ai/tools.ts`) serves both ways in:
- **MCP**: stateless Streamable HTTP at `/api/mcp`. Read: `list_boards`, `search_cards`, `get_card`, `recent_activity`, `period_report`, `summary`. With a write key also `create_card`, `move_card`, `add_comment`.
- **In the app**: the workspace's own provider, one of the server's (`ai_providers`) or the person's own ChatGPT plan; `lib/ai-presets.ts` lists the known ones. Keys are encrypted with AES-256-GCM under `APP_SECRET`. Read tools only, limited to what the person asking may see. Questions are kept as conversations in `talks`, seen only by the person who asked. `@Panok` in a comment is answered under the same card.

## Phone
Flutter without a state library: `Session` holds one signed-in account, its cached resources and its optimistic changes; `Accounts` holds several servers side by side. Tokens are in the platform's secure storage. Answers are kept on disk, so the app opens with the last known state when offline. Firebase options come from `--dart-define-from-file`; without them the app builds and runs, without push.

The screens talk to one `Api`, which comes in two more kinds. `PhoneApi` answers from `Book`, a copy of the server's rules in memory saved on the phone, for use without an account. `SyncedApi` talks to the server and keeps what cannot be sent now in a queue; ids are made on the phone, so sending twice does no harm. On sign-in the phone's work goes to `POST /api/me/import` in one transaction, files follow, and only then is the phone's copy deleted.
