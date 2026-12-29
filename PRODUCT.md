# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
Chosen by the owner: Vite, React and Hono deployable to Vercel, Drizzle ORM on Neon Postgres (`PGURL`), S3 or local file storage, pnpm, Tailwind 4 + daisyUI 5, Lucide icons, Resend for mail. Flutter for iOS and Android (`dev.yesil.panok`). Local Postgres in Docker, data bound outside the repo.

## Users
A small team that sells to and works with municipalities and private companies. Two postures, often the same person at different moments:
- **The one doing the work** (işi yapan): in the field or at a desk, needs "what do I do next, where, who do I call".
- **The one following the work** (işi takip eden): needs "what moved, what is stuck, who has it" without asking anyone.

## Product Purpose
Track the team's own work: client visits, preparing and sending presentations, on-site measurements, software development, phone calls to inform someone. Success: anyone can open Panok and know the state of any job in seconds, on a phone or a desktop.

## Positioning
A Trello-like board where every card also answers "which institution, which person, which phone number, where", and whose state can be questioned in plain language from inside Panok or from any MCP client.

## Operating Context
Visits and measurements happen away from the desk, on a phone, often outdoors. Presentations and documents are attached to the job. Turkish is the working language; English is fully supported. The team comes from Trello and expects its card behaviour.

## Capabilities and Constraints
- Workspaces: everyone gets a default one, can rename it, and can invite others. The app always reopens the last workspace.
- Boards with editable columns. Defaults: Plan, Bekliyor, Yapılıyor, Bitti, İptal. A column has a kind: normal, done, cancelled. A card in a done column counts as finished.
- Cards: labels, assignees, followers, subtasks, comments with mentions, files, dates with reminders, institution and contact.
- Views: board, list, all-cards (column shown, latest state as the subtitle, sorted by last movement), calendar.
- Doer and follower screens; interface choices are remembered per user.
- Accounts are invite only. The first administrator comes from environment variables.
- AI, two ways: an MCP server other platforms connect to with a Panok API key, and in-app questions through the workspace's own Claude, OpenAI or Hugging Face key, including by mentioning @panok in a comment.
- Mobile: signs in to panok.ewaverim.com by default; long-pressing the logo reveals a server address field; several servers can be signed in.
- Card templates per job type were offered and not chosen for the first version.
- No Firebase project, Apple Developer account or Mac exists yet: push and iOS builds are prepared but unverified.

## Brand Commitments
- Name: Panok. Published at panok.ewaverim.com.
- The app icon is a rounded square in an iOS-like liquid-glass treatment and appears as one piece inside the logo.
- Boards carry soft colours that work in both light and dark themes. Theme and language follow the system by default.

## Evidence on Hand
No customers, testimonials or metrics to cite. The landing page must not invent any. Product screens may be shown with clearly synthetic demo data.

## Product Principles
1. State before detail: where a job stands is readable without opening it.
2. One tap from a job to the action it needs: call, navigate, open the file.
3. Behave like Trello where Trello is known; differ only where the job demands it.
4. Remember how each person works.
5. Nothing changes silently: every movement leaves a trace the right people see.

## Accessibility & Inclusion
Keyboard alternative for every drag, WCAG AA contrast in both themes, reduced motion respected, colour never the only signal.
