import { z } from "zod";
import { describeLine } from "../../lib/describe";
import { dayStart } from "../../lib/periods";
import { EVENT_KINDS, type EventKind } from "../../lib/steps";
import { env } from "../env";
import { AppError, found } from "../errors";
import type { Ctx } from "../services/access";
import { addComment, createCard, getCard, listActivity, listCards, moveCard, plainText, type CardFilter, type CardSummary } from "../services/cards";
import { listFiles, readFile, readFiles } from "../services/files";
import { cardUrl, summarize } from "../services/summaries";
import { bootstrap } from "../services/workspaces";

/** Limits set by the caller, never by the model: a tool argument can narrow them but not widen them. */
export type ToolScope = { boardId?: string; timeZone: string; locale: "tr" | "en" };

/** A result that has to be looked at. How it is handed over depends on who asks. */
export class Media {
  constructor(readonly note: string, readonly name: string, readonly mime: string, readonly base64: string) {}
}

type Tool<S extends z.ZodObject = z.ZodObject> = {
  name: string; title: string; description: string; write?: boolean; input: S;
  run: (ctx: Ctx, input: z.infer<S>, scope: ToolScope) => Promise<unknown>;
};
const tool = <S extends z.ZodObject>(definition: Tool<S>) => definition as unknown as Tool;

type World = Awaited<ReturnType<typeof bootstrap>>;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}… [cut, ${text.length} characters]` : text);

function present(world: World, card: CardSummary, scope: ToolScope) {
  const board = [...world.boards, ...world.archivedBoards].find((item) => item.id === card.boardId);
  const column = board?.columns.find((item) => item.id === card.columnId);
  const name = (id: string) => world.members.find((member) => member.id === id)?.name ?? "?";
  return {
    id: card.id, number: card.number, title: card.title, board: board?.name, column: column?.name,
    state: column?.kind === "normal" ? "open" : column?.kind,
    doing: card.assigneeIds.map(name), following: card.watcherIds.map(name),
    labels: card.labelIds.map((id) => world.labels.find((label) => label.id === id)?.name).filter(Boolean),
    institution: world.organizations.find((item) => item.id === card.organizationId)?.name,
    due: card.dueAt ?? undefined, completed: card.completedAt ?? undefined,
    subtasks: card.subtasksTotal ? `${card.subtasksDone}/${card.subtasksTotal}` : undefined,
    last_change: card.lastActivityAt,
    last_state: card.lastActivity ? `${card.lastActivity.actor ?? "Panok"}: ${plainText(describeLine(scope.locale, card.lastActivity.type, card.lastActivity.data, scope.timeZone))}` : undefined,
    url: `${env.appUrl}/ui/w/${world.id}/c/${card.id}`,
  };
}

const boardIn = (world: World, scope: ToolScope, id?: string) => {
  const wanted = scope.boardId ?? id;
  if (!wanted) return undefined;
  if (scope.boardId && id && id !== scope.boardId) throw new AppError("not_found", "Outside the board this conversation is limited to");
  return found(world.boards.find((board) => board.id === wanted));
};

const day = z.iso.date();
/** Whole days of the person asking, both ends included. */
const daysOf = ({ from, to }: { from?: string; to?: string }, scope: ToolScope) => ({ from: from ? dayStart(from, scope.timeZone) : undefined, to: to ? dayStart(to, scope.timeZone, 1) : undefined });
const MOST = 60;
/** As the summary calls its lists, and as a model reads them. */
const LISTS: Record<string, string> = { finished: "finished_jobs", created: "created_jobs", worked: "worked_on_and_still_open", overdue: "overdue_now_jobs", next: "due_in_the_next_7_days" };

export const TOOLS: Tool[] = [
  tool({
    name: "list_boards", title: "List boards",
    description: "Lists the workspace's boards with their columns, plus its members, labels and institutions with their ids. Call this first when you need an id for another tool.",
    input: z.object({}),
    async run(ctx, _input, scope) {
      const world = await bootstrap(ctx);
      // Limited to one board, only the institutions that board works with are named.
      const known = scope.boardId ? new Set((await listCards(ctx, { boardIds: [scope.boardId], status: "all", limit: 1000 })).cards.map((card) => card.organizationId)) : null;
      return {
        workspace: world.name,
        boards: world.boards.filter((board) => !scope.boardId || board.id === scope.boardId).map(({ id, name, columns }) => ({ id, name, columns })),
        members: world.members.map(({ id, name }) => ({ id, name })), labels: world.labels.map(({ id, name }) => ({ id, name })),
        institutions: world.organizations.filter((item) => !known || known.has(item.id)).map(({ id, name, kind }) => ({ id, name, kind })),
      };
    },
  }),
  tool({
    name: "search_cards", title: "Search jobs",
    description: "Finds cards (jobs) by text, board, person, label, institution, state or date. Returns each card's column, people and latest state, newest movement first. Combine filters; all must match.",
    input: z.object({
      text: z.string().optional().describe("Words to find in the title, description, label or institution. Turkish letters and case do not matter."),
      board_id: z.uuid().optional(), column_id: z.uuid().optional(),
      doing_user_id: z.union([z.uuid(), z.literal("none")]).optional().describe("The person assigned to do it, or 'none' for unassigned jobs"),
      following_user_id: z.uuid().optional(), label_ids: z.array(z.uuid()).optional(), institution_id: z.uuid().optional(),
      state: z.enum(["open", "done", "cancelled", "all"]).default("open"),
      due: z.enum(["overdue", "today", "week", "none", "any"]).optional(),
      due_from: day.optional().describe("Only jobs due on this day or later, as YYYY-MM-DD"), due_to: day.optional().describe("Only jobs due on this day or earlier"),
      unchanged_for_days: z.number().int().min(1).max(365).optional().describe("Only open jobs without any activity for this many days"),
      sort: z.enum(["activity", "moved", "due", "created"]).default("activity"),
      limit: z.number().int().min(1).max(50).default(20),
    }),
    async run(ctx, input, scope) {
      const world = await bootstrap(ctx);
      const board = boardIn(world, scope, input.board_id);
      const due = daysOf({ from: input.due_from, to: input.due_to }, scope);
      const filter: CardFilter = {
        dueFrom: due.from, dueTo: due.to,
        q: input.text, boardIds: board ? [board.id] : undefined, columnId: input.column_id, assigneeIds: input.doing_user_id ? [input.doing_user_id] : undefined, watcherId: input.following_user_id,
        labelIds: input.label_ids, organizationIds: input.institution_id ? [input.institution_id] : undefined, status: input.state, due: input.due, staleDays: input.unchanged_for_days,
        sort: input.sort, limit: input.limit, timeZone: scope.timeZone,
      };
      const { total, cards } = await listCards(ctx, filter);
      return { total, shown: cards.length, cards: cards.map((card) => present(world, card, scope)) };
    },
  }),
  tool({
    name: "get_card", title: "Read a job",
    description: "Reads one card in full: description, subtasks, comments, file names, history and, if the key allows it, the contact person.",
    input: z.object({ card_id: z.uuid().optional(), number: z.number().int().optional().describe("The card number, as in #42") }),
    async run(ctx, input, scope) {
      const world = await bootstrap(ctx);
      const id = input.card_id ?? (await listCards(ctx, { q: `#${found(input.number)}`, status: "all", limit: 50 })).cards.find((card) => card.number === input.number)?.id;
      const card = await getCard(ctx, found(id));
      boardIn(world, scope, card.boardId);
      const name = (userId: string | null) => world.members.find((member) => member.id === userId)?.name;
      return {
        ...present(world, card, scope), description: clip(card.description, 6000),
        subtasks: card.subtasks.map((item) => ({ title: item.title, done: !!item.doneAt, doing: name(item.assigneeId) })),
        contact: world.contacts.find((contact) => contact.id === card.contactId),
        institution_details: world.organizations.find((item) => item.id === card.organizationId),
        files: card.files.map(({ id, name, size }) => ({ id, name, size })),
        comments: card.comments.slice(0, 30).map((item) => ({ by: item.isAi ? "Panok AI" : item.author, at: item.createdAt, text: clip(plainText(item.body), 1500) })),
        history: card.activity.slice(0, 30).map((item) => `${item.createdAt.toISOString()} ${item.actor ?? "Panok"}: ${plainText(describeLine(scope.locale, item.type, item.data, scope.timeZone))}`),
      };
    },
  }),
  tool({
    name: "search_files", title: "Find files",
    description: "Finds files attached to cards or added to the workspace, newest first. Words are looked for in the file name, in the card's title and inside the text of PDF, Word, Excel, PowerPoint and text files; all words must match. Without words it lists the files. Follow with read_file to answer from what a file says.",
    input: z.object({
      text: z.string().max(200).optional().describe("A few words, not a sentence. Turkish letters and case do not matter."),
      kind: z.enum(["image", "document", "other"]).optional(), card_id: z.uuid().optional(), board_id: z.uuid().optional(),
      limit: z.number().int().min(1).max(50).default(20), offset: z.number().int().min(0).default(0),
    }),
    async run(ctx, input, scope) {
      const world = await bootstrap(ctx);
      const board = boardIn(world, scope, input.board_id);
      await readFiles(ctx.workspaceId);
      const { total, files } = await listFiles(ctx, { q: input.text, kind: input.kind, cardId: input.card_id, boardId: board?.id, limit: input.limit, offset: input.offset });
      return { total, shown: files.length, files: files.map((file) => ({
        id: file.id, name: file.name, type: file.mime, size: file.size, added: file.createdAt, by: world.members.find((member) => member.id === file.uploaderId)?.name,
        card: file.cardId ? `#${file.cardNumber} ${file.cardTitle}` : undefined, card_id: file.cardId ?? undefined, has_text: file.readable ?? undefined, found_in_text: file.glimpse ?? undefined,
        url: file.cardId ? `${env.appUrl}/ui/w/${world.id}/c/${file.cardId}` : `${env.appUrl}/ui/w/${world.id}/files`,
      })) };
    },
  }),
  tool({
    name: "read_file", title: "Read a file",
    description: "Reads a file found with search_files or get_card: the text of PDF, Word, Excel, PowerPoint and text files, a part at a time, or the picture itself for photos and scanned PDFs. Go on with `from` set to `next_from` when the answer may stand further on.",
    input: z.object({ file_id: z.uuid(), from: z.number().int().min(0).default(0).describe("Where in the text to start, in characters") }),
    async run(ctx, input, scope) {
      if (scope.boardId && !(await listFiles(ctx, { ids: [input.file_id], boardId: scope.boardId, limit: 1 })).total) throw new AppError("not_found");
      const file = await readFile(ctx, input.file_id);
      const about = { name: file.name, type: file.mime, size: file.size };
      if (file.text) {
        const end = input.from + 24_000;
        return { ...about, characters: file.text.length, next_from: end < file.text.length ? end : undefined, text: file.text.slice(input.from, end) };
      }
      const image = /^image\/(png|jpe?g|gif|webp)$/.test(file.mime), scan = file.mime === "application/pdf";
      if (!image && !scan) return { ...about, unreadable: "Nothing in this kind of file can be read here. Only its name and card are known." };
      // What providers take in one piece, with room for the encoding.
      if (file.size > (image ? 3_700_000 : 15_000_000)) return { ...about, unreadable: "Too large to look at." };
      return new Media(JSON.stringify(about), file.name, file.mime === "image/jpg" ? "image/jpeg" : file.mime, Buffer.from(await file.bytes()).toString("base64"));
    },
  }),
  tool({
    name: "recent_activity", title: "Recent movement",
    description: "The history, newest first: moves, comments, assignments, files. Without dates it is what happened most recently. Give dates, a person, words or kinds to look further back; go on with `before` set to `next_before` while there is more. For an overview of a week or a month start with period_report.",
    input: z.object({
      board_id: z.uuid().optional(), from: day.optional().describe("First day, as YYYY-MM-DD"), to: day.optional().describe("Last day, included"),
      user_id: z.uuid().optional().describe("Only what this person did"), text: z.string().max(200).optional().describe("Words in the job's title or in what was written"),
      kinds: z.array(z.enum(Object.keys(EVENT_KINDS) as [EventKind, ...EventKind[]])).optional(),
      limit: z.number().int().min(1).max(100).default(40), before: z.number().int().optional(),
    }),
    async run(ctx, input, scope) {
      const board = boardIn(await bootstrap(ctx), scope, input.board_id);
      const rows = await listActivity(ctx, { boardId: board?.id, ...daysOf(input, scope), actorIds: input.user_id ? [input.user_id] : undefined, q: input.text, kinds: input.kinds, before: input.before, limit: input.limit + 1 });
      const shown = rows.slice(0, input.limit);
      return {
        events: shown.map((row) => ({ at: row.createdAt, who: row.actor ?? "Panok", card: `#${row.cardNumber} ${row.cardTitle}`, card_id: row.cardId, url: cardUrl(ctx.workspaceId, row.cardId),
          what: clip(plainText(describeLine(scope.locale, row.type, row.data, scope.timeZone)), 300) })),
        next_before: rows.length > shown.length ? shown.at(-1)!.id : undefined,
      };
    },
  }),
  tool({
    name: "period_report", title: "What was done in a period",
    description: "What was done between two days: jobs finished, jobs created, jobs worked on, comments, and who did how much. Use it for questions such as \"what did we do last week\" or \"last month\", for everyone, one board or one person. It also has what is overdue now and due in the next 7 days. Follow with recent_activity or get_card for what was said or done on a job.",
    input: z.object({ from: day.describe("First day, as YYYY-MM-DD"), to: day.describe("Last day, included"), board_id: z.uuid().optional(), user_id: z.uuid().optional().describe("Only this person's own work") }),
    async run(ctx, input, scope) {
      if (input.to < input.from) throw new AppError("invalid", "The last day is before the first");
      const world = await bootstrap(ctx), board = boardIn(world, scope, input.board_id);
      const person = input.user_id ? found(world.members.find((member) => member.id === input.user_id)) : null;
      const { from, to } = daysOf(input, scope);
      const report = await summarize({ workspaceId: ctx.workspaceId, userId: person?.id ?? ctx.userId }, person ? "me" : board?.id ?? "workspace", "week", { from: from!, to: to! }, scope, board?.id);
      const [finished, created, comments, open, overdue] = report.numbers.map((item) => item.value);
      return {
        about: person ? [person.name, board?.name].filter(Boolean).join(", ") : report.about, from: input.from, to: input.to, finished, created, comments, open_now: open, overdue_now: overdue,
        ...Object.fromEntries(report.lists.map((part) => [LISTS[part.key] ?? part.key, {
          total: part.total, items: part.items.slice(0, MOST).map((item) => ({ name: item.text, note: item.note || undefined, url: item.cardId && cardUrl(ctx.workspaceId, item.cardId) })),
        }])),
      };
    },
  }),
  tool({
    name: "summary", title: "Where things stand",
    description: "Counts of open, overdue, unassigned, stuck and recently finished jobs per board and per person. Use it for general status questions, then search_cards for the jobs behind a number.",
    input: z.object({ board_id: z.uuid().optional() }),
    async run(ctx, input, scope) {
      const world = await bootstrap(ctx);
      const only = boardIn(world, scope, input.board_id);
      const base = { boardIds: only ? [only.id] : undefined, limit: 1000, timeZone: scope.timeZone };
      const [open, overdue, stuck, done] = await Promise.all([
        listCards(ctx, { ...base, status: "open" }), listCards(ctx, { ...base, due: "overdue" }),
        listCards(ctx, { ...base, staleDays: 3 }), listCards(ctx, { ...base, status: "done", sort: "moved" }),
      ]);
      const weekAgo = Date.now() - 7 * 86_400_000;
      const finished = done.cards.filter((card) => card.completedAt && new Date(card.completedAt).getTime() > weekAgo);
      const count = (cards: CardSummary[], test: (card: CardSummary) => boolean) => cards.filter(test).length;
      const measure = (test: (card: CardSummary) => boolean) => ({
        open: count(open.cards, test), overdue: count(overdue.cards, test), unchanged_3_days: count(stuck.cards, test), finished_last_7_days: count(finished, test),
      });
      return {
        total: { ...measure(() => true), unassigned: count(open.cards, (card) => !card.assigneeIds.length) },
        boards: world.boards.filter((board) => !only || board.id === only.id).map((board) => ({
          id: board.id, name: board.name, ...measure((card) => card.boardId === board.id),
          columns: board.columns.filter((column) => column.kind === "normal").map((column) => ({ name: column.name, cards: count(open.cards, (card) => card.columnId === column.id) })),
        })),
        people: world.members.map((member) => ({ id: member.id, name: member.name, ...measure((card) => card.assigneeIds.includes(member.id)) })),
      };
    },
  }),
  tool({
    name: "create_card", title: "Create a job", write: true,
    description: "Creates a card in a column. Get the column id from list_boards.",
    input: z.object({ column_id: z.uuid(), title: z.string().min(1).max(300), description: z.string().max(20_000).optional(), doing_user_ids: z.array(z.uuid()).optional(),
      due: z.iso.datetime({ offset: true }).optional() }),
    async run(ctx, input) {
      const card = await createCard(ctx, { columnId: input.column_id, title: input.title, description: input.description, assigneeIds: input.doing_user_ids, dueAt: input.due ? new Date(input.due) : null, dueHasTime: !!input.due });
      return { ...card, url: `${env.appUrl}/ui/w/${ctx.workspaceId}/c/${card.id}` };
    },
  }),
  tool({
    name: "move_card", title: "Move a job", write: true,
    description: "Moves a card to the end of another column. Moving into a 'done' column finishes the job.",
    input: z.object({ card_id: z.uuid(), column_id: z.uuid() }),
    run: (ctx, input) => moveCard(ctx, input.card_id, { columnId: input.column_id }),
  }),
  tool({
    name: "add_comment", title: "Comment on a job", write: true,
    description: "Adds a comment to a card in the name of the key's owner. Followers are notified.",
    input: z.object({ card_id: z.uuid(), text: z.string().min(1).max(10_000) }),
    run: (ctx, input) => addComment(ctx, input.card_id, input.text),
  }),
];
