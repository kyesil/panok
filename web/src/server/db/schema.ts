import { QUIET_SECONDS } from "../../lib/notify";
import type { Period } from "../../lib/periods";
import { sql } from "drizzle-orm";
import {
  bigint, bigserial, boolean, customType, doublePrecision, foreignKey, index, integer, jsonb,
  pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

/** Until the administrator chooses another number. */
export const DAILY_QUESTIONS = 60;

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => at("created_at").notNull().defaultNow();
/** Fractional index keys are compared byte by byte, so the column must not use a language collation. */
const position = customType<{ data: string }>({ dataType: () => 'text COLLATE "C"' });

export type Prefs = Record<string, string | number | boolean | null | string[]>;

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  isAdmin: boolean("is_admin").notNull().default(false),
  prefs: jsonb("prefs").$type<Prefs>().notNull().default({}),
  lastWorkspaceId: uuid("last_workspace_id"),
  /** How long a phone may go unused before it has to sign in again. Null: it stays signed in until someone signs it out. */
  mobileSessionDays: integer("mobile_session_days").default(180),
  /** Closed by an administrator: nothing is deleted, but nobody gets in with it. */
  disabledAt: at("disabled_at"),
  createdAt: createdAt(),
});

export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  client: text("client").$type<"web" | "mobile">().notNull(),
  userAgent: text("user_agent"),
  /** Null: does not end by itself. */
  expiresAt: at("expires_at"),
  lastUsedAt: at("last_used_at").notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [index("sessions_user").on(t.userId)]);

export const passwordResets = pgTable("password_resets", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: at("expires_at").notNull(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: at("reset_at").notNull(),
});

export const workspaces = pgTable("workspaces", {
  id: id(),
  name: text("name").notNull(),
  /** Bumped inside every mutation transaction while holding the row lock: gives gap-free, commit-ordered revisions. */
  changeSeq: bigint("change_seq", { mode: "number" }).notNull().default(0),
  cardCounter: integer("card_counter").notNull().default(0),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export type Role = "owner" | "admin" | "member";
export const members = pgTable("workspace_members", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").$type<Role>().notNull().default("member"),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("members_user").on(t.userId)]);

export const invites = pgTable("invites", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role").$type<Role>().notNull().default("member"),
  tokenHash: text("token_hash").notNull().unique(),
  invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: at("expires_at").notNull(),
  createdAt: createdAt(),
}, (t) => [unique("invites_workspace_email").on(t.workspaceId, t.email)]);

export const boards = pgTable("boards", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color").notNull().default("sage"),
  position: position("position").notNull(),
  archivedAt: at("archived_at"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [unique("boards_tenant").on(t.workspaceId, t.id), unique("boards_position").on(t.workspaceId, t.position)]);

export type ColumnKind = "normal" | "done" | "cancelled";
export const columns = pgTable("columns", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  boardId: uuid("board_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind").$type<ColumnKind>().notNull().default("normal"),
  position: position("position").notNull(),
}, (t) => [
  foreignKey({ columns: [t.workspaceId, t.boardId], foreignColumns: [boards.workspaceId, boards.id], name: "columns_board" }).onDelete("cascade"),
  unique("columns_tenant").on(t.workspaceId, t.boardId, t.id),
  unique("columns_position").on(t.boardId, t.position),
]);

export const organizations = pgTable("organizations", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").$type<"municipality" | "company" | "other">().notNull().default("municipality"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  notes: text("notes"),
  createdAt: createdAt(),
}, (t) => [unique("organizations_tenant").on(t.workspaceId, t.id)]);

export const contacts = pgTable("contacts", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  /** Empty for someone who belongs to no institution. */
  organizationId: uuid("organization_id"),
  name: text("name").notNull(),
  title: text("title"),
  phone: text("phone"),
  email: text("email"),
}, (t) => [
  foreignKey({ columns: [t.workspaceId, t.organizationId], foreignColumns: [organizations.workspaceId, organizations.id], name: "contacts_organization" }).onDelete("cascade"),
  unique("contacts_tenant").on(t.workspaceId, t.id),
]);

export const cards = pgTable("cards", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  boardId: uuid("board_id").notNull(),
  columnId: uuid("column_id").notNull(),
  number: integer("number").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  position: position("position").notNull(),
  startAt: at("start_at"),
  dueAt: at("due_at"),
  dueHasTime: boolean("due_has_time").notNull().default(false),
  remindMinutes: integer("remind_minutes"),
  remindAt: at("remind_at"),
  /** The remind_at value already delivered; rescheduling changes remind_at and so re-arms the reminder. */
  remindedFor: at("reminded_for"),
  completedAt: at("completed_at"),
  archivedAt: at("archived_at"),
  organizationId: uuid("organization_id"),
  contactId: uuid("contact_id"),
  lastActivityId: bigint("last_activity_id", { mode: "number" }),
  lastActivityAt: at("last_activity_at").notNull().defaultNow(),
  lastMovedAt: at("last_moved_at").notNull().defaultNow(),
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [
  foreignKey({ columns: [t.workspaceId, t.boardId, t.columnId], foreignColumns: [columns.workspaceId, columns.boardId, columns.id], name: "cards_column" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.organizationId], foreignColumns: [organizations.workspaceId, organizations.id], name: "cards_organization" }),
  foreignKey({ columns: [t.workspaceId, t.contactId], foreignColumns: [contacts.workspaceId, contacts.id], name: "cards_contact" }),
  unique("cards_tenant").on(t.workspaceId, t.id),
  unique("cards_number").on(t.workspaceId, t.number),
  unique("cards_position").on(t.columnId, t.position),
  index("cards_recent").on(t.workspaceId, t.lastActivityAt),
  index("cards_due").on(t.workspaceId, t.dueAt),
  index("cards_remind").on(t.remindAt).where(sql`${t.remindAt} is not null`),
]);

const cardRef = (t: { workspaceId: any; cardId: any }, name: string) =>
  foreignKey({ columns: [t.workspaceId, t.cardId], foreignColumns: [cards.workspaceId, cards.id], name }).onDelete("cascade");

export const labels = pgTable("labels", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color").notNull().default("sage"),
  createdAt: createdAt(),
}, (t) => [unique("labels_tenant").on(t.workspaceId, t.id)]);

export const cardLabels = pgTable("card_labels", {
  workspaceId: uuid("workspace_id").notNull(),
  cardId: uuid("card_id").notNull(),
  labelId: uuid("label_id").notNull(),
}, (t) => [
  primaryKey({ columns: [t.cardId, t.labelId] }), cardRef(t, "card_labels_card"),
  foreignKey({ columns: [t.workspaceId, t.labelId], foreignColumns: [labels.workspaceId, labels.id], name: "card_labels_label" }).onDelete("cascade"),
]);

/** Assignees do the work, watchers follow it. Both must be members, and leaving the workspace removes them. */
const person = (table: string) => pgTable(table, {
  workspaceId: uuid("workspace_id").notNull(),
  cardId: uuid("card_id").notNull(),
  userId: uuid("user_id").notNull(),
}, (t) => [
  primaryKey({ columns: [t.cardId, t.userId] }), cardRef(t, `${table}_card`),
  foreignKey({ columns: [t.workspaceId, t.userId], foreignColumns: [members.workspaceId, members.userId], name: `${table}_member` }).onDelete("cascade"),
  index(`${table}_user`).on(t.userId),
]);
export const assignees = person("card_assignees");
export const watchers = person("card_watchers");

export const subtasks = pgTable("subtasks", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  cardId: uuid("card_id").notNull(),
  title: text("title").notNull(),
  doneAt: at("done_at"),
  assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
  dueAt: at("due_at"),
  position: position("position").notNull(),
}, (t) => [cardRef(t, "subtasks_card"), index("subtasks_card_idx").on(t.cardId)]);

export const comments = pgTable("comments", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  cardId: uuid("card_id").notNull(),
  /** Null when Panok's assistant wrote it. */
  authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
  isAi: boolean("is_ai").notNull().default(false),
  body: text("body").notNull(),
  mentions: uuid("mentions").array().notNull().default(sql`'{}'::uuid[]`),
  editedAt: at("edited_at"),
  createdAt: createdAt(),
}, (t) => [cardRef(t, "comments_card"), index("comments_card_idx").on(t.cardId, t.createdAt)]);

export const attachments = pgTable("attachments", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  /** Null: added to the workspace's files, not to a card. */
  cardId: uuid("card_id"),
  uploaderId: uuid("uploader_id").references(() => users.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: bigint("size", { mode: "number" }).notNull(),
  storageKey: text("storage_key").notNull().unique(),
  status: text("status").$type<"pending" | "ready">().notNull().default("pending"),
  createdAt: createdAt(),
}, (t) => [cardRef(t, "attachments_card"), index("attachments_card_idx").on(t.cardId), index("attachments_workspace_idx").on(t.workspaceId, t.createdAt)]);

/** What is written in a file, to search in and for the assistant to read. A row with a null text says that there is none. */
export const fileTexts = pgTable("file_texts", {
  fileId: uuid("file_id").primaryKey().references(() => attachments.id, { onDelete: "cascade" }),
  text: text("text"),
  createdAt: createdAt(),
});

/** Stored objects nothing points to any more, until they are really gone. */
export const trash = pgTable("trashed_files", { key: text("key").primaryKey(), createdAt: createdAt() });

export const activities = pgTable("activities", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  boardId: uuid("board_id").notNull(),
  cardId: uuid("card_id").notNull(),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  via: text("via").notNull().default("web"),
  type: text("type").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  /** Until then the same person's next change to the card goes into this line, and nobody is notified. Null: told at once. */
  closesAt: at("closes_at"),
  createdAt: createdAt(),
}, (t) => [cardRef(t, "activities_card"), index("activities_card_idx").on(t.cardId, t.id), index("activities_workspace_idx").on(t.workspaceId, t.id), index("activities_actor_idx").on(t.workspaceId, t.actorId, t.id)]);

/** What changed at which revision, so clients refetch only what moved. Pruned after a week. */
export const changes = pgTable("changes", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  seq: bigint("seq", { mode: "number" }).notNull(),
  scope: text("scope").$type<"card" | "board" | "workspace">().notNull(),
  boardId: uuid("board_id"),
  cardId: uuid("card_id"),
  createdAt: createdAt(),
}, (t) => [index("changes_seq").on(t.workspaceId, t.seq)]);

export type Delivery = "none" | "pending" | "sending" | "sent" | "failed";
export const notifications = pgTable("notifications", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  /** Null, like the card, for a summary: it is about a day or a year, not about a card. */
  boardId: uuid("board_id"),
  cardId: uuid("card_id"),
  /** The line of history it tells about. One notification per line and person. */
  activityId: bigint("activity_id", { mode: "number" }).references(() => activities.id, { onDelete: "cascade" }),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  type: text("type").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  /** False: only by phone or e-mail, not in the inbox. */
  listed: boolean("listed").notNull().default(true),
  /** Same event, same person: one row, however often it is retried. */
  dedupeKey: text("dedupe_key"),
  readAt: at("read_at"),
  email: text("email_state").$type<Delivery>().notNull().default("none"),
  push: text("push_state").$type<Delivery>().notNull().default("none"),
  attempts: integer("attempts").notNull().default(0),
  leasedUntil: at("leased_until"),
  /** When it is told. In the future while the line of history is still open: until then nobody sees it. */
  createdAt: createdAt(),
}, (t) => [
  cardRef(t, "notifications_card"),
  uniqueIndex("notifications_line").on(t.activityId, t.userId),
  index("notifications_user").on(t.userId, t.createdAt),
  uniqueIndex("notifications_dedupe").on(t.userId, t.dedupeKey),
  index("notifications_outbox").on(t.createdAt).where(sql`${t.email} in ('pending','sending') or ${t.push} in ('pending','sending')`),
]);

/** One row: what an administrator set for the whole server, apart from the assistant. */
export const serverSettings = pgTable("server_settings", {
  id: integer("id").primaryKey().default(1),
  /** 0: every change is a line and a notification of its own. */
  quietSeconds: integer("quiet_seconds").notNull().default(QUIET_SECONDS),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

/** A summary someone wants at the end of every day, week, month or year. */
export const summaries = pgTable("summaries", {
  id: id(),
  userId: uuid("user_id").notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  /** "me", "workspace" or the id of a board. */
  about: text("about").notNull(),
  boardId: uuid("board_id").references(() => boards.id, { onDelete: "cascade" }),
  period: text("period").$type<Period>().notNull(),
  /** By e-mail, or kept ready as a file. */
  via: text("via").$type<"mail" | "md">().notNull(),
  /** The end of the last period that was dealt with. */
  coveredTo: at("covered_to").notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("summaries_one").on(t.userId, t.workspaceId, t.about, t.period),
  // Leaving the workspace ends them.
  foreignKey({ columns: [t.workspaceId, t.userId], foreignColumns: [members.workspaceId, members.userId], name: "summaries_member" }).onDelete("cascade"),
]);

export const devices = pgTable("devices", {
  token: text("token").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(),
  locale: text("locale").notNull().default("tr"),
  createdAt: createdAt(),
}, (t) => [index("devices_user").on(t.userId)]);

export type KeyScope = "read" | "write";
export const apiKeys = pgTable("api_keys", {
  id: id(),
  userId: uuid("user_id").notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  scope: text("scope").$type<KeyScope>().notNull().default("read"),
  contacts: boolean("contacts").notNull().default(false),
  expiresAt: at("expires_at"),
  lastUsedAt: at("last_used_at"),
  createdAt: createdAt(),
}, (t) => [
  // Losing membership deletes the key.
  foreignKey({ columns: [t.workspaceId, t.userId], foreignColumns: [members.workspaceId, members.userId], name: "api_keys_member" }).onDelete("cascade"),
]);

/** The workspace's own key. `provider` is the id of a preset in lib/ai-presets. */
export const aiSettings = pgTable("ai_settings", {
  workspaceId: uuid("workspace_id").primaryKey().references(() => workspaces.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  keySealed: text("key_sealed").notNull(),
  keyHint: text("key_hint").notNull(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

/** Connections an administrator set up for the whole server. A workspace's own key goes before them. */
export const aiProviders = pgTable("ai_providers", {
  id: id(),
  name: text("name").notNull(),
  preset: text("preset").notNull(),
  /** Null: the preset's own address. */
  baseUrl: text("base_url"),
  model: text("model").notNull(),
  /** How much the model can take in at once. Null: nothing is cut. */
  contextTokens: integer("context_tokens"),
  /** Null for servers that ask for no key. */
  keySealed: text("key_sealed"),
  keyHint: text("key_hint"),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
/** One row: which of those connections answers unless someone chooses another, and what the assistant has to keep to everywhere. */
export const serverAi = pgTable("server_ai", {
  id: integer("id").primaryKey().default(1),
  providerId: uuid("provider_id").references(() => aiProviders.id, { onDelete: "set null" }),
  /** Tells this installation apart when people sign in with ChatGPT. Never changes. */
  hostId: uuid("host_id").notNull().defaultRandom(),
  /** Null: the rules Panok comes with. */
  rules: text("rules"),
  /** Questions a person may ask in a day. Null: as many as they like. */
  dailyQuestions: integer("daily_questions").default(DAILY_QUESTIONS),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

/** Someone's own ChatGPT plan, used for their own questions only. */
export const chatgptPlans = pgTable("chatgpt_plans", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  /** Issued by OpenAI at the first sign-in and kept for the next ones. */
  clientId: text("client_id"),
  subject: text("subject"),
  email: text("email"),
  model: text("model"),
  /** A sign-in under way: state, nonce and verifier. */
  attemptSealed: text("attempt_sealed"),
  /** Access, refresh and ID token. Null when signed out. */
  tokensSealed: text("tokens_sealed"),
  expiresAt: at("expires_at"),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

/** A conversation with Panok. Only the person who asked sees it. */
export const talks = pgTable("talks", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Limited to one board. Goes with it, since the answers speak of nothing else. */
  boardId: uuid("board_id").references(() => boards.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  turns: jsonb("turns").$type<{ role: "user" | "assistant"; content: string }[]>().notNull(),
  /** Set while an answer is being looked for. */
  askedAt: at("asked_at"),
  failed: jsonb("failed").$type<{ code: string; message: string | null }>(),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("talks_recent").on(t.userId, t.workspaceId, t.updatedAt)]);

/** Whose comments and notifications someone does not want to see. */
export const blocks = pgTable("user_blocks", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  blockedId: uuid("blocked_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.userId, t.blockedId] })]);

export type ReportKind = "comment" | "file" | "person" | "block";
export type ReportReason = "rude" | "private" | "unrelated" | "other";
/** What someone asked an administrator to look at, and who blocked whom. Keeps the words as they were, in case they are changed afterwards. */
export const reports = pgTable("reports", {
  id: id(),
  kind: text("kind").$type<ReportKind>().notNull(),
  reason: text("reason").$type<ReportReason>(),
  note: text("note"),
  reporterId: uuid("reporter_id").references(() => users.id, { onDelete: "set null" }),
  /** Whom it is about. Null when Panok's assistant wrote it. */
  subjectId: uuid("subject_id").references(() => users.id, { onDelete: "set null" }),
  workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  cardId: uuid("card_id"),
  targetId: uuid("target_id"),
  excerpt: text("excerpt"),
  resolvedAt: at("resolved_at"),
  resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("reports_recent").on(t.createdAt)]);

/** Faults of the application itself, one row for each kind however often it happens. */
export const faults = pgTable("faults", {
  id: text("id").primaryKey(),
  source: text("source").notNull(),
  place: text("place").notNull(),
  message: text("message").notNull(),
  stack: text("stack"),
  count: integer("count").notNull().default(1),
  firstAt: at("first_at").notNull().defaultNow(),
  lastAt: at("last_at").notNull().defaultNow(),
}, (t) => [index("faults_recent").on(t.lastAt)]);

/** What happened to accounts, for administrators. Work on cards has its own history. Holds no names: they go when the account goes. */
export const events = pgTable("events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  type: text("type").notNull(),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  subjectId: uuid("subject_id").references(() => users.id, { onDelete: "set null" }),
  workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("events_recent").on(t.createdAt)]);
