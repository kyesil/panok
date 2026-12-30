import { keepPreviousData, QueryClient, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useSearchParams } from "wouter";
import { localeOf, type Locale } from "../lib/describe";
import { pickedLocale } from "../lib/locale";
import { applyTheme, type Theme } from "../lib/theme";
import { api, ApiError, get, type Activity, type Board, type Card, type CardDetail, type CardList, type Column, type Home, type Me, type Notification, type Prefs, type Workspace } from "./api";
import { STRINGS, type Strings } from "./strings";
import { toast } from "./parts/toast";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500) } },
});

/* ---- language ------------------------------------------------------------- */
const LocaleContext = createContext<Locale>("tr");
export const useLocale = () => useContext(LocaleContext);
export const useS = (): Strings => STRINGS[useLocale()];
/** What people see until they choose a language in settings: the one picked on the public page, else the browser's. */
export const deviceLocale = (): Locale => pickedLocale(document.cookie) ?? (navigator.language?.toLowerCase().startsWith("tr") ? "tr" : "en");
export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  return <LocaleContext value={locale}>{children}</LocaleContext>;
}
export const errorText = (s: Strings, error: unknown) => s.errors[error instanceof ApiError ? error.code : "server_error"] ?? s.errors.server_error;

/* ---- the person ------------------------------------------------------------ */
const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;
export const useMeQuery = () => useQuery({ queryKey: ["me"], queryFn: () => get<Me>("/me") });

/** Preferences follow the person to every device; the screen changes at once and the server catches up. */
export function useSetPrefs() {
  const client = useQueryClient();
  return useCallback((prefs: Prefs) => {
    client.setQueryData<Me>(["me"], (me) => me && { ...me, user: { ...me.user, prefs: { ...me.user.prefs, ...prefs } } });
    return api("PATCH", "/me", { prefs }).catch(() => client.invalidateQueries({ queryKey: ["me"] }));
  }, [client]);
}

export function MeProvider({ me, children }: { me: Me; children: ReactNode }) {
  const setPrefs = useSetPrefs();
  const { prefs } = me.user;
  const theme = (prefs.theme as Theme | undefined) ?? "system";
  useEffect(() => {
    applyTheme(theme);
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyTheme(theme);
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [theme]);
  useEffect(() => {
    // Mail and reminders are written on the server, which needs to know this device's language and clock.
    const now = { deviceLocale: deviceLocale(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    if (prefs.deviceLocale !== now.deviceLocale || prefs.timeZone !== now.timeZone) void setPrefs(now);
  }, []);
  return <MeContext value={me}><LocaleProvider locale={localeOf(prefs.locale, deviceLocale())}>{children}</LocaleProvider></MeContext>;
}

/* ---- the open workspace ------------------------------------------------------ */
export type Ws = {
  ws: Workspace; id: string; canManage: boolean;
  board: (id: string) => Board | undefined; column: (id: string) => Column | undefined;
  member: (id: string | null | undefined) => Workspace["members"][number] | undefined;
  sync: () => Promise<void>;
};
const WsContext = createContext<Ws | null>(null);
export const useWs = () => useContext(WsContext)!;

export function WsProvider({ ws, children }: { ws: Workspace; children: ReactNode }) {
  const client = useQueryClient();
  const seq = useRef(ws.seq);
  const running = useRef<Promise<void> | null>(null);
  const id = ws.id;

  const sync = useCallback(async () => {
    // One at a time; a call during a running check gets a fresh one after it.
    if (running.current) await running.current;
    const work = (async () => {
      const news = await get<{ seq: number; resync: boolean; workspace: boolean; boardIds: string[]; cardIds: string[] }>(`/w/${id}/sync?since=${seq.current}`);
      if (news.seq === seq.current) return;
      seq.current = news.seq;
      const stale: unknown[][] = [["cards", id], ["home", id], ["activity", id], ["files", id], ["notifications"]];
      if (news.workspace || news.resync) stale.push(["ws", id]);
      if (news.resync) stale.push(["card", id]); else stale.push(...news.cardIds.map((card) => ["card", id, card]));
      await Promise.all(stale.map((queryKey) => client.invalidateQueries({ queryKey })));
    })().catch((error) => {
      // Removed from the workspace, or signed out: the next read explains it.
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) void client.invalidateQueries({ queryKey: ["me"] });
    }).finally(() => { running.current = null; });
    running.current = work;
    return work;
  }, [client, id]);

  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") void sync(); };
    const timer = setInterval(tick, 7000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [sync]);

  const value = useMemo<Ws>(() => {
    const boards = new Map([...ws.boards, ...ws.archivedBoards].map((board) => [board.id, board]));
    const columns = new Map([...boards.values()].flatMap((board) => board.columns.map((column) => [column.id, column] as const)));
    const members = new Map(ws.members.map((member) => [member.id, member]));
    return {
      ws, id: ws.id, canManage: ws.role !== "member", sync,
      board: (key) => boards.get(key), column: (key) => columns.get(key), member: (key) => (key ? members.get(key) : undefined),
    };
  }, [ws, sync]);
  return <WsContext value={value}>{children}</WsContext>;
}

/** Sends a change to this workspace, then brings the screen up to date. Resolves to undefined after telling the person why it failed. */
export function useSend() {
  const { id, sync } = useWs();
  const s = useS();
  return useCallback(async <T = any,>(method: string, path: string, body?: unknown): Promise<T | undefined> => {
    try {
      const result = await api<T>(method, `/w/${id}${path}`, body);
      void sync();
      return result;
    } catch (error) {
      toast({ text: errorText(s, error), tone: "error" });
      void queryClient.invalidateQueries({ queryKey: ["cards", id] });
      void queryClient.invalidateQueries({ queryKey: ["home", id] });
      void queryClient.invalidateQueries({ queryKey: ["summary", id] });
      void queryClient.invalidateQueries({ queryKey: ["card", id] });
      return undefined;
    }
  }, [id, sync, s]);
}

/** Moves on once a minute and whenever the window is looked at again, so "today" and "overdue" stay true on a screen left open. */
export function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 60_000));
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 60_000));
    const timer = setInterval(tick, 20_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);
  return now;
}

/* ---- reading --------------------------------------------------------------- */
export type Filter = { q?: string; ids?: string[]; who?: string[]; label?: string[]; org?: string[]; due?: string; involved?: string; status?: string; sort?: string; boardIds?: string[]; archived?: boolean; limit?: number; dueFrom?: string; dueTo?: string };
function toQuery(filter: Filter) {
  const params = new URLSearchParams();
  const set = (key: string, value: string | string[] | number | boolean | undefined) => {
    const text = Array.isArray(value) ? value.join(",") : value;
    if (text !== undefined && text !== "" && text !== false) params.set(key, String(text));
  };
  set("q", filter.q?.trim()); set("ids", filter.ids); set("assigneeIds", filter.who); set("labelIds", filter.label); set("organizationIds", filter.org); set("due", filter.due);
  set("involvedId", filter.involved); set("status", filter.status); set("sort", filter.sort); set("boardIds", filter.boardIds); set("archived", filter.archived); set("limit", filter.limit);
  set("dueFrom", filter.dueFrom); set("dueTo", filter.dueTo);
  return params.toString();
}
export function useCards(filter: Filter, enabled = true) {
  const { id } = useWs();
  const query = toQuery(filter);
  return useQuery({ queryKey: ["cards", id, query], queryFn: () => get<CardList>(`/w/${id}/cards?${query}`), placeholderData: keepPreviousData, enabled });
}
export function useCard(cardId: string, poll = false) {
  const { id } = useWs();
  return useQuery({ queryKey: ["card", id, cardId], queryFn: () => get<CardDetail>(`/w/${id}/cards/${cardId}`), refetchInterval: poll ? 2500 : false });
}
export function useHome() {
  const { id } = useWs();
  return useQuery({ queryKey: ["home", id], queryFn: () => get<Home>(`/w/${id}/home`), /* Lateness comes with time, not with a change. */ refetchInterval: 300_000 });
}
export function useActivity(boardId?: string) {
  const { id } = useWs();
  return useQuery({ queryKey: ["activity", id, boardId], queryFn: () => get<Activity[]>(`/w/${id}/activity?limit=40${boardId ? `&boardId=${boardId}` : ""}`) });
}
/** What someone did, or what others did on the cards they follow, back to the beginning. */
export function useMyActivity(of: "mine" | "followed") {
  const { id } = useWs();
  return useInfiniteQuery({
    queryKey: ["activity", id, "of", of], initialPageParam: 0,
    queryFn: ({ pageParam }) => get<Activity[]>(`/w/${id}/activity?of=${of}&limit=40${pageParam ? `&before=${pageParam}` : ""}`),
    getNextPageParam: (page) => (page.length === 40 ? page.at(-1)!.id : undefined),
  });
}
export const useNotifications = () => useQuery({ queryKey: ["notifications"], queryFn: () => get<{ items: Notification[]; unread: number }>("/me/notifications?summaries=true"), refetchInterval: 30_000 });
/** The inbox itself: every page, and with `unread` exactly what the badge counts. Its key starts like the one above, so both refresh together. */
export const useInbox = (unread: boolean) => useInfiniteQuery({
  queryKey: ["notifications", unread ? "unread" : "all"], initialPageParam: "",
  queryFn: ({ pageParam }) => get<{ items: Notification[]; unread: number }>(`/me/notifications?summaries=true&unread=${unread}${pageParam ? `&before=${encodeURIComponent(pageParam)}` : ""}`),
  getNextPageParam: (page) => (page.items.length === 50 ? page.items.at(-1)!.createdAt : undefined),
});
export function useMarkRead() {
  const client = useQueryClient();
  return useCallback((which: { ids?: string[]; cardId?: string; all?: boolean }) => {
    client.setQueryData<{ items: Notification[]; unread: number }>(["notifications"], (old) => {
      if (!old) return old;
      const hit = (item: Notification) => !item.readAt && (which.all || which.ids?.includes(item.id) || which.cardId === item.cardId);
      return { unread: which.all ? 0 : Math.max(0, old.unread - old.items.filter(hit).length), items: old.items.map((item) => (hit(item) ? { ...item, readAt: new Date().toISOString() } : item)) };
    });
    void api("POST", "/me/notifications/read", which).catch(() => {}).then(() => client.invalidateQueries({ queryKey: ["notifications"] }));
  }, [client]);
}

/* ---- where we are ------------------------------------------------------------ */
export function usePath() {
  const { id } = useWs();
  return useCallback((rest = "") => `/w/${id}${rest}`, [id]);
}

/** The open card lives in the address, over whatever is behind it: Back closes it and a copied link opens it. */
export function useOpenCard() {
  const [location, navigate] = useLocation();
  const [params] = useSearchParams();
  const cardId = params.get("card");
  const to = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("card", id); else next.delete("card");
    return `${location}${next.size ? `?${next}` : ""}`;
  };
  return {
    cardId,
    open: (id: string) => navigate(to(id), { state: { overlay: true }, replace: !!cardId }),
    close: () => { if (history.state?.overlay) history.back(); else navigate(to(null), { replace: true }); },
  };
}

/* ---- changing cards on screen before the server answers ------------------------- */
function editLists(ws: string, edit: (cards: Card[]) => Card[]) {
  queryClient.setQueriesData<CardList>({ queryKey: ["cards", ws] }, (old) => old && { ...old, cards: edit(old.cards) });
  queryClient.setQueriesData<Home>({ queryKey: ["home", ws] }, (old) => old && {
    ...old, open: edit(old.open), done: edit(old.done), assigned: edit(old.assigned), overdue: edit(old.overdue), unassigned: edit(old.unassigned), stale: edit(old.stale), following: edit(old.following),
  });
}

/** What lists and the card showed before a change, to put back when it did not happen: a phone without a connection cannot simply ask again. */
function remember(ws: string, cardId: string) {
  const before = [["cards", ws], ["home", ws], ["card", ws, cardId]].flatMap((queryKey) => queryClient.getQueriesData({ queryKey }));
  return () => { for (const [key, data] of before) { queryClient.setQueryData(key, data); void queryClient.invalidateQueries({ queryKey: key, exact: true }); } };
}

export function useCardActions() {
  const ctx = useWs();
  const { id, sync, column, board } = ctx;
  const send = useSend();
  const s = useS();

  const patch = useCallback(async (cardId: string, body: Record<string, unknown>, show: Partial<CardDetail> = {}) => {
    const restore = remember(id, cardId);
    if (Object.keys(show).length) {
      await queryClient.cancelQueries({ queryKey: ["card", id, cardId] });
      editLists(id, (cards) => cards.map((card) => (card.id === cardId ? { ...card, ...show } : card)));
      queryClient.setQueryData<CardDetail>(["card", id, cardId], (old) => old && { ...old, ...show });
    }
    const result = await send("PATCH", `/cards/${cardId}`, body);
    if (!result) restore();
    return result;
  }, [id, send]);

  /** People and labels travel as what was added and removed, so a colleague's choice made at the same moment stays. */
  const choose = useCallback((card: Card, key: "assigneeIds" | "labelIds", next: string[]) => {
    const added = next.filter((item) => !card[key].includes(item));
    const removed = card[key].filter((item) => !next.includes(item));
    return patch(card.id, key === "assigneeIds" ? { assign: added, unassign: removed } : { addLabels: added, removeLabels: removed }, { [key]: next });
  }, [patch]);

  const move = useCallback(async (card: Card, columnId: string, beforeId: string | null, quiet = false) => {
    const from = card.columnId;
    const to = column(columnId);
    if (!to) return;
    const boardId = [...ctx.ws.boards].find((item) => item.columns.some((entry) => entry.id === columnId))?.id ?? card.boardId;

    const restore = remember(id, card.id);
    await queryClient.cancelQueries({ queryKey: ["cards", id] });
    editLists(id, (cards) => {
      const current = cards.find((item) => item.id === card.id);
      if (!current) return cards;
      const moved = { ...current, columnId, boardId, completedAt: to.kind === "done" ? new Date().toISOString() : null };
      const rest = cards.filter((item) => item.id !== card.id);
      const at = beforeId ? rest.findIndex((item) => item.id === beforeId) : -1;
      return at < 0 ? [...rest, moved] : [...rest.slice(0, at), moved, ...rest.slice(at)];
    });
    queryClient.setQueryData<CardDetail>(["card", id, card.id], (old) => old && { ...old, columnId, boardId });

    const result = await send<{ version: number; was: { columnId: string; beforeId: string | null } }>("POST", `/cards/${card.id}/move`, { columnId, beforeId, fromColumnId: from });
    if (!result) return restore();
    if (quiet) return;
    toast({
      text: from === columnId ? s.reordered(card.title) : s.moved(card.title, to.name),
      action: { label: s.undo, run: async () => {
        // Refused by the server when a colleague has touched the card since.
        const back = await send("POST", `/cards/${card.id}/move`, { ...result.was, version: result.version });
        if (back) { void sync(); toast({ text: s.undone }); }
      } },
    });
  }, [id, column, ctx.ws.boards, send, sync, s]);

  /** The column that finishes a card, or for a finished one the last working column. */
  const nextFor = useCallback((card: Card) => {
    const columns = board(card.boardId)?.columns ?? [];
    return column(card.columnId)?.kind !== "normal" ? columns.filter((item) => item.kind === "normal").at(-1) : columns.find((item) => item.kind === "done");
  }, [board, column]);

  /** Into another column: what is finished goes on top, everything else to the end. */
  const setColumn = useCallback((card: Card, columnId: string) => {
    const first = column(columnId)?.kind !== "done" ? null : queryClient.getQueriesData<CardList>({ queryKey: ["cards", id] }).flatMap(([, data]) => data?.cards ?? []).find((item) => item.columnId === columnId);
    return move(card, columnId, first?.id ?? null);
  }, [column, id, move]);

  return { patch, choose, move, nextFor, setColumn };
}
