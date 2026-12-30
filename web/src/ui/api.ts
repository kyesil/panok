import type { listCards, getCard, home, listActivity } from "../server/services/cards";
import type { listFaults, listPeople, listReports, readStats } from "../server/services/admin";
import type { readServerAi } from "../server/ai/providers";
import type { readServer } from "../server/services/server";
import type { listSummaries, readSummary } from "../server/services/summaries";
import type { listSessions } from "../server/services/auth";
import type { bootstrap, listInvites, listWorkspaces } from "../server/services/workspaces";

/** What a value looks like after a trip through JSON. */
type Json<T> = T extends Date ? string : T extends (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T;
type Result<F extends (...args: any[]) => Promise<any>> = Json<Awaited<ReturnType<F>>>;

export type Card = Result<typeof listCards>["cards"][number];
export type CardList = Result<typeof listCards>;
export type CardDetail = Result<typeof getCard>;
export type Home = Result<typeof home>;
export type Activity = Result<typeof listActivity>[number];
export type Workspace = Result<typeof bootstrap>;
export type Board = Workspace["boards"][number];
export type Column = Board["columns"][number];
export type Member = Workspace["members"][number];
export type Label = Workspace["labels"][number];
export type Organization = Workspace["organizations"][number];
export type Contact = Workspace["contacts"][number];
export type Invite = Result<typeof listInvites>[number];
export type Prefs = Record<string, string | number | boolean | null | string[]>;
export type Me = {
  user: { id: string; email: string; name: string; isAdmin: boolean; prefs: Prefs; lastWorkspaceId: string | null };
  workspaces: Result<typeof listWorkspaces>;
  blocked: { id: string; name: string }[]; openReports: number;
  server: { url: string; maxUploadBytes: number; mail: boolean; push: boolean; chatgpt: boolean };
};
export type Notification = {
  id: string; type: string; data: Record<string, any>; readAt: string | null; createdAt: string; workspaceId: string; /** Null, with the card's name, for a summary. */ boardId: string | null; cardId: string | null;
  actorId: string | null; actor: string | null; cardTitle: string | null; cardNumber: number | null; boardName: string | null; workspaceName: string;
};
export type Person = Result<typeof listPeople>[number];
export type Report = Result<typeof listReports>[number];
export type Stats = Result<typeof readStats>;
export type AdminEvent = { id: number; type: string; createdAt: string; actorId: string | null; actor: string | null; workspace: string | null; subjectId?: string | null; subject?: string | null; via?: string };
export type Fault = Result<typeof listFaults>[number];
export type ServerAi = Result<typeof readServerAi>;
export type ServerSettings = Result<typeof readServer>;
export type Summary = Result<typeof readSummary>;
export type SummaryWish = Result<typeof listSummaries>[number];
export type Sessions = { items: Result<typeof listSessions>; mobileDays: number | null };
export type ApiKey = {
  id: string; name: string; prefix: string; scope: "read" | "write"; contacts: boolean; workspaceId: string;
  expiresAt: string | null; lastUsedAt: string | null; createdAt: string;
};

export class ApiError extends Error {
  constructor(readonly code: string, readonly status: number, message: string, readonly details?: any) { super(message); }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method, credentials: "same-origin",
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch { throw new ApiError("offline", 0, "offline"); }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.error?.code ?? "server_error", response.status, data?.error?.message ?? response.statusText, data?.error?.details);
  return data as T;
}
export const get = <T,>(path: string) => api<T>("GET", path);
