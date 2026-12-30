import { QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Building2, CalendarDays, Check, ChevronDown, ChevronsUpDown, FolderOpen, History, House, Layers, LayoutGrid, LogOut, Plus, Search, Settings, ShieldCheck, Sparkles, User, type IconNode } from "lucide";
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, Redirect, Route, Router, Switch, useLocation, useRoute } from "wouter";
import { localeOf } from "../lib/describe";
import { api, ApiError, get, type CardDetail, type Workspace } from "./api";
import { CardDialog } from "./card/dialog";
import { NewCard } from "./card/create";
import { StatusHost } from "./card/status";
import { deviceLocale, errorText, LocaleProvider, MeProvider, queryClient, useMe, useMeQuery, useNotifications, useOpenCard, usePath, useS, useSend, useWs, WsProvider } from "./data";
import { Avatar, Bone, Dialog, DialogHead, Empty, Field, Icon, IconButton, Logo, MenuItem, MenuLine, MenuTitle, Popover, Swatches } from "./parts/base";
import { Toasts } from "./parts/toast";
import { AskView } from "./views/ask";
import { BoardView } from "./views/board";
import { CalendarView } from "./views/calendar";
import { CardsView } from "./views/cards";
import { ShellContext, Head, type Shell } from "./views/head";
import { EventsView } from "./views/events";
import { HomeView } from "./views/home";
import { FilesView } from "./views/files";
import { InboxView } from "./views/inbox";
import { OrganizationsView } from "./views/organizations";
import { ProfileView } from "./views/profile";
import { SearchDialog } from "./views/search";
import { SettingsView } from "./views/settings";

/** Few people run a server; the others need not load what is for that. */
const AdminView = lazy(() => import("./views/admin"));

export default function App() {
  return <QueryClientProvider client={queryClient}><Router base="/ui"><LocaleProvider locale={deviceLocale()}><Start /></LocaleProvider></Router></QueryClientProvider>;
}

const signIn = () => { location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`); };

function Start() {
  const { data: me, error, refetch } = useMeQuery();
  const s = useS();
  const signedOut = error instanceof ApiError && error.status === 401;
  useEffect(() => { if (signedOut) signIn(); }, [signedOut]);
  if (signedOut || (!me && !error)) return <Splash />;
  if (!me) return <div className="grid min-h-dvh place-items-center"><Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty></div>;
  return (
    <MeProvider me={me}>
      <Switch>
        <Route path="/w/:ws/*?">{(params) => <Open key={params.ws} id={params.ws} />}</Route>
        <Route path="/admin/:section?">{(params) => <Redirect to={me.user.lastWorkspaceId ? `/w/${me.user.lastWorkspaceId}/admin/${params.section ?? ""}` : "/"} replace />}</Route>
        {/* Someone coming back from OpenAI brings the answer along in the address. */}
        <Route path="/profile/:section?">{(params) => <Redirect to={me.user.lastWorkspaceId ? `/w/${me.user.lastWorkspaceId}/profile/${params.section ?? ""}${location.search}` : "/"} replace />}</Route>
        <Route>{me.user.lastWorkspaceId ? <Redirect to={`/w/${me.user.lastWorkspaceId}`} replace /> : <Splash />}</Route>
      </Switch>
      <Toasts />
    </MeProvider>
  );
}

function Splash() {
  return <div className="flex min-h-dvh" aria-busy="true"><div className="w-58 space-y-3 p-4 max-md:hidden"><Bone className="h-9" /><Bone className="h-6 w-2/3" /><Bone className="h-6 w-1/2" /><Bone className="h-6 w-3/5" /></div><div className="flex-1 space-y-4 p-6"><Bone className="h-8 w-48" /><Bone className="h-24" /><Bone className="h-24" /></div></div>;
}

/** The app always comes back to the workspace that was open last. */
function Open({ id }: { id: string }) {
  const me = useMe();
  const s = useS();
  const { data: ws, error } = useQuery({ queryKey: ["ws", id], queryFn: () => get<Workspace>(`/w/${id}`) });
  useEffect(() => { if (ws && me.user.lastWorkspaceId !== id) void api("PATCH", "/me", { lastWorkspaceId: id }).then(() => queryClient.invalidateQueries({ queryKey: ["me"] })).catch(() => {}); }, [ws?.id, id]);
  const lost = error instanceof ApiError && [403, 404].includes(error.status);
  if (error instanceof ApiError && error.status === 401) { signIn(); return <Splash />; }
  if (lost && me.user.lastWorkspaceId && me.user.lastWorkspaceId !== id) return <Redirect to={`/w/${me.user.lastWorkspaceId}`} replace />;
  if (error && !ws) return <div className="grid min-h-dvh place-items-center"><Empty title={errorText(s, error)}><a className="btn" href="/ui/">{s.retry}</a></Empty></div>;
  if (!ws) return <Splash />;
  return <WsProvider ws={ws}><Frame /></WsProvider>;
}

function Frame() {
  const { id } = useWs();
  const { user } = useMe();
  const s = useS();
  const { cardId } = useOpenCard();
  const [location] = useLocation();
  const [, board] = useRoute<{ ws: string; id: string }>("/w/:ws/b/:id");
  const [layer, setLayer] = useState<{ kind: "search" | "board" | "workspace" } | { kind: "card"; day?: string; organizationId?: string } | null>(null);
  const close = () => setLayer(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setLayer({ kind: "search" }); } };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { document.querySelector("main")?.scrollTo(0, 0); }, [location]);
  const shell = useMemo<Shell>(() => ({
    newCard: (options) => setLayer({ kind: "card", ...options }), search: () => setLayer({ kind: "search" }), newBoard: () => setLayer({ kind: "board" }),
    switcher: <Switcher onNew={() => setLayer({ kind: "workspace" })} />,
    account: <AccountMenu onNewWorkspace={() => setLayer({ kind: "workspace" })} />,
  }), []);
  return (
    <ShellContext value={shell}>
      <a href="#main" className="btn btn-primary btn-sm fixed top-2 left-2 z-50 -translate-y-16 focus:translate-y-0">{s.home}</a>
      <div className="flex h-dvh">
        <Sidebar onSearch={shell.search} onNewBoard={() => setLayer({ kind: "board" })} onNewWorkspace={() => setLayer({ kind: "workspace" })} />
        <main id="main" tabIndex={-1} className="relative flex min-w-0 flex-1 flex-col overflow-y-auto outline-none max-md:pb-[calc(3.75rem+env(safe-area-inset-bottom))]">
          <Switch>
            <Route path={`/w/${id}`}><HomeView /></Route>
            <Route path={`/w/${id}/b/:id`}>{(params) => <BoardView key={params.id} id={params.id} />}</Route>
            <Route path={`/w/${id}/boards`}><BoardsView onNew={() => setLayer({ kind: "board" })} /></Route>
            <Route path={`/w/${id}/cards`}><CardsView /></Route>
            <Route path={`/w/${id}/calendar`}><CalendarView /></Route>
            <Route path={`/w/${id}/files`}><FilesView /></Route>
            <Route path={`/w/${id}/ask/:talk?`}>{(params) => <AskView talk={params.talk} />}</Route>
            <Route path={`/w/${id}/inbox`}><InboxView /></Route>
            <Route path={`/w/${id}/events`}><EventsView /></Route>
            <Route path={`/w/${id}/organizations/:org?`}>{(params) => <OrganizationsView id={params.org} />}</Route>
            <Route path={`/w/${id}/profile/:section?`}>{(params) => <ProfileView section={params.section} />}</Route>
            <Route path={`/w/${id}/settings/profile`}><Redirect to={`/w/${id}/profile/details`} replace /></Route>
            <Route path={`/w/${id}/settings/:section?`}>{(params) => <SettingsView section={params.section} />}</Route>
            {user.isAdmin && <Route path={`/w/${id}/admin/:section?`}>{(params) => <Suspense fallback={<Head title={s.admin} action={null} />}><AdminView section={params.section} /></Suspense>}</Route>}
            <Route path={`/w/${id}/c/:card`}>{(params) => <CardLink id={params.card} />}</Route>
            <Route><Head title={s.home} /><Empty title={s.errors.not_found} /></Route>
          </Switch>
        </main>
      </div>
      <Tabs />
      {cardId && <CardDialog key={cardId} id={cardId} />}
      <StatusHost />
      {layer?.kind === "search" && <SearchDialog onClose={close} />}
      {layer?.kind === "card" && <NewCard boardId={board?.id} day={layer.day} organizationId={layer.organizationId} onClose={close} />}
      {layer?.kind === "board" && <NewBoard onClose={close} />}
      {layer?.kind === "workspace" && <NewWorkspace onClose={close} />}
    </ShellContext>
  );
}

/** A shared card link: opens the card over its own board. */
function CardLink({ id }: { id: string }) {
  const s = useS();
  const path = usePath();
  const { id: ws, board } = useWs();
  const { data, error } = useQuery({ queryKey: ["card", ws, id], queryFn: () => get<CardDetail>(`/w/${ws}/cards/${id}`) });
  if (error) return <><Head title={s.cards} /><Empty title={errorText(s, error)} /></>;
  if (!data) return <Splash />;
  return <Redirect to={`${path(board(data.boardId)?.archivedAt ? "/cards" : `/b/${data.boardId}`)}?card=${id}`} replace />;
}

function Item({ href, icon, children, count, exact }: { href: string; icon: ReactNode; children: ReactNode; count?: number; exact?: boolean }) {
  const [location] = useLocation();
  const here = exact ? location === href : location === href || location.startsWith(`${href}/`);
  return <Link href={href} aria-current={here ? "page" : undefined} className={`flex h-9 items-center gap-2.5 rounded-field px-2.5 text-sm font-medium transition-colors duration-150 ${here ? "bg-base-content/[.08]" : "text-base-content/80 hover:bg-base-content/[.05] hover:text-base-content"}`}>{icon}<span className="min-w-0 flex-1 truncate">{children}</span>{!!count && <span className="tabular rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-content">{count > 99 ? "99+" : count}</span>}</Link>;
}

function Workspaces({ close, onNew }: { close: () => void; onNew: () => void }) {
  const s = useS();
  const { workspaces } = useMe();
  const { id } = useWs();
  const [, navigate] = useLocation();
  return <><MenuTitle>{s.workspaces}</MenuTitle>{workspaces.map((item) => <MenuItem key={item.id} active={item.id === id} hint={item.id === id ? <Icon of={Check} size={16} /> : undefined} onClick={() => { close(); navigate(`/w/${item.id}`); }}>{item.name}</MenuItem>)}<MenuItem icon={<Icon of={Plus} />} onClick={() => { close(); onNew(); }}>{s.newWorkspace}</MenuItem></>;
}

function Sidebar({ onSearch, onNewBoard, onNewWorkspace }: { onSearch: () => void; onNewBoard: () => void; onNewWorkspace: () => void }) {
  const s = useS();
  const path = usePath();
  const { ws } = useWs();
  const { user, openReports } = useMe();
  const { data: news } = useNotifications();
  return (
    <nav aria-label={s.menu} className="flex w-58 shrink-0 flex-col border-r border-line px-3 py-3.5 max-md:hidden">
      <Link href={path()} className="mb-3 w-fit rounded-field px-2"><Logo className="text-[1.4rem]" /></Link>
      <Popover label={s.workspaces} width={240} button={(props) => <button type="button" className="mb-2 flex h-10 items-center gap-2 rounded-field bg-base-100 px-2.5 text-left text-sm font-semibold shadow-card" {...props}><span className="min-w-0 flex-1 truncate">{ws.name}</span><Icon of={ChevronsUpDown} size={16} className="text-muted" /></button>}>{(close) => <Workspaces close={close} onNew={onNewWorkspace} />}</Popover>
      <button type="button" onClick={onSearch} className="mb-1 flex h-9 items-center gap-2.5 rounded-field px-2.5 text-sm text-muted hover:bg-base-content/[.05]"><Icon of={Search} /><span className="flex-1 text-left">{s.searchShort}</span><kbd className="font-sans text-xs">Ctrl K</kbd></button>
      <Item exact href={path()} icon={<Icon of={House} />}>{s.home}</Item>
      <Item href={path("/inbox")} icon={<Icon of={Bell} />} count={news?.unread}>{s.inbox}</Item>
      <Item href={path("/events")} icon={<Icon of={History} />}>{s.events}</Item>
      <Item href={path("/ask")} icon={<Icon of={Sparkles} />}>{s.askPanok}</Item>
      <Item href={path("/cards")} icon={<Icon of={Layers} />}>{s.cards}</Item>
      <Item href={path("/files")} icon={<Icon of={FolderOpen} />}>{s.files}</Item>
      <Item href={path("/calendar")} icon={<Icon of={CalendarDays} />}>{s.calendar}</Item>
      <Item href={path("/organizations")} icon={<Icon of={Building2} />}>{s.organizations}</Item>
      <div className="mt-5 mb-1 flex items-center justify-between pl-2.5"><h2 className="text-xs font-medium text-muted">{s.boards}</h2><IconButton of={Plus} size={16} label={s.newBoard} onClick={onNewBoard} /></div>
      <div className="min-h-0 flex-1 overflow-y-auto">{ws.boards.map((board) => <div key={board.id} data-hue={board.color}><Item href={path(`/b/${board.id}`)} icon={<span className="mx-0.5 grid size-3.5 place-items-center"><span className="tint-dot size-3 rounded-[4px]" /></span>}>{board.name}</Item></div>)}</div>
      <div className="h-2" />
      <Item href={path("/settings")} icon={<Icon of={Settings} />}>{s.settings}</Item>
      {user.isAdmin && <Item href={path("/admin")} icon={<Icon of={ShieldCheck} />} count={openReports}>{s.admin}</Item>}
      <AccountRow />
    </nav>
  );
}

const signOut = async () => { await api("POST", "/me/logout", {}).catch(() => {}); queryClient.clear(); location.assign("/login"); };
function AccountRow() {
  const s = useS();
  const { user } = useMe();
  const path = usePath();
  const [location] = useLocation();
  const here = location.startsWith(path("/profile"));
  return <div className="mt-2 flex items-center gap-1 border-t border-line pt-2"><Link href={path("/profile")} aria-current={here ? "page" : undefined} title={s.profile} className={`flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-field px-2 text-sm font-medium transition-colors duration-150 ${here ? "bg-base-content/[.08]" : "hover:bg-base-content/[.05]"}`}><Avatar id={user.id} name={user.name} size={28} /><span className="min-w-0 flex-1 truncate">{user.name}</span></Link><IconButton of={LogOut} size={16} label={s.signOut} onClick={() => void signOut()} /></div>;
}

/** On a phone the home screen is headed by the workspace itself. */
function Switcher({ onNew }: { onNew: () => void }) {
  const s = useS();
  const { ws } = useWs();
  return <Popover label={s.workspaces} width={260} button={(props) => <button type="button" className="flex min-h-11 max-w-full items-center gap-1" {...props}><span className="min-w-0 truncate">{ws.name}</span><Icon of={ChevronDown} size={18} className="shrink-0 text-muted" /></button>}>{(close) => <Workspaces close={close} onNew={onNew} />}</Popover>;
}

/** Everything the phone's five tabs leave out. */
function AccountMenu({ onNewWorkspace }: { onNewWorkspace: () => void }) {
  const s = useS();
  const path = usePath();
  const { user } = useMe();
  const [, navigate] = useLocation();
  const { data: news } = useNotifications();
  const go = (close: () => void, to: string) => () => { close(); navigate(path(to)); };
  return (<span className="flex items-center">
    <Link href={path("/events")} aria-label={s.events} title={s.events} className="grid h-11 w-9 place-items-center rounded-full"><Icon of={History} size={21} /></Link>
    <Link href={path("/inbox")} aria-label={news?.unread ? `${s.inbox}: ${news.unread}` : s.inbox} className="relative grid h-11 w-9 place-items-center rounded-full"><Icon of={Bell} size={21} />{!!news?.unread && <span className="tabular absolute top-1 left-[calc(50%+.1rem)] rounded-full bg-primary px-1.5 text-[.68rem] leading-4 font-semibold text-primary-content">{news.unread > 99 ? "99+" : news.unread}</span>}</Link>
    <Popover align="end" label={s.account} button={(props) => <button type="button" className="grid h-11 w-10 place-items-center rounded-full" aria-label={s.account} {...props}><Avatar id={user.id} name={user.name} size={30} /></button>}>
      {(close) => <><Workspaces close={close} onNew={onNewWorkspace} /><MenuLine />
        <MenuItem icon={<Icon of={Building2} />} onClick={go(close, "/organizations")}>{s.organizations}</MenuItem>
        <MenuItem icon={<Icon of={User} />} onClick={go(close, "/profile")}>{s.profile}</MenuItem><MenuItem icon={<Icon of={Settings} />} onClick={go(close, "/settings")}>{s.settings}</MenuItem>{user.isAdmin && <MenuItem icon={<Icon of={ShieldCheck} />} onClick={go(close, "/admin")}>{s.admin}</MenuItem>}<MenuLine /><MenuItem icon={<Icon of={LogOut} />} onClick={() => void signOut()}>{s.signOut}</MenuItem></>}
    </Popover>
  </span>);
}

function Tabs() {
  const s = useS();
  const path = usePath();
  const [location] = useLocation();
  const { id, ws } = useWs();
  const { user } = useMe();
  // Boards open where someone left off; the others are one tap away in the board's own name.
  const lastBoard = ws.boards.find((board) => board.id === user.prefs[`board:${id}`]) ?? ws.boards[0];
  // A question asked from a board is about that board, until told otherwise.
  const here = ws.boards.find((board) => location === path(`/b/${board.id}`));
  const tabs: [string, IconNode, string, boolean][] = [
    [path(), House, s.home, location === path()], [path(lastBoard ? `/b/${lastBoard.id}` : "/boards"), LayoutGrid, s.boards, /\/(boards|b\/)/.test(location)],
    [path(here ? `/ask?board=${here.id}` : "/ask"), Sparkles, s.askPanok, /\/ask(\/|$)/.test(location)],
    [path("/cards"), Layers, s.cards, /\/(cards|calendar)$/.test(location)], [path("/files"), FolderOpen, s.files, location.endsWith("/files")],
  ];
  return (
    <nav aria-label={s.menu} className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-base-100 pb-[env(safe-area-inset-bottom)] md:hidden">
      {tabs.map(([href, icon, name, here]) => <Link key={href} href={href} aria-current={here ? "page" : undefined} className={`flex h-15 flex-col items-center justify-center gap-0.5 px-0.5 text-[.72rem] font-medium focus-visible:-outline-offset-2 ${here ? "text-primary" : "text-muted"}`}><Icon of={icon} size={22} /><span className="max-w-full truncate">{name}</span></Link>)}
    </nav>
  );
}

function BoardsView({ onNew }: { onNew: () => void }) {
  const s = useS();
  const path = usePath();
  const { ws } = useWs();
  return (
    <><Head title={s.boards} />
      <ul className="grid gap-2.5 px-2.5 pb-10 sm:grid-cols-2 md:px-6 xl:grid-cols-3">
        {ws.boards.map((board) => <li key={board.id} data-hue={board.color}><Link href={path(`/b/${board.id}`)} className="tint flex min-h-24 flex-col justify-between rounded-box p-4"><span className="text-lg font-semibold">{board.name}</span><span className="truncate text-sm">{board.columns.map((column) => column.name).join(" · ")}</span></Link></li>)}
        <li><button type="button" onClick={onNew} className="flex min-h-24 w-full items-center gap-2 rounded-box border border-dashed border-base-content/25 p-4 font-medium text-muted hover:text-base-content"><Icon of={Plus} />{s.newBoard}</button></li>
      </ul></>
  );
}

function NewBoard({ onClose }: { onClose: () => void }) {
  const s = useS();
  const path = usePath();
  const { user } = useMe();
  const { ws, sync } = useWs();
  const send = useSend();
  const [, navigate] = useLocation();
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(["lagoon", "apricot", "sky", "sand", "rose", "olive", "slate", "sage"].find((hue) => !ws.boards.some((board) => board.color === hue)) ?? "sky");
  return (
    <Dialog label={s.newBoard} onClose={onClose}><DialogHead title={s.newBoard} onClose={onClose} />
      <form className="space-y-5 px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); const made = await send<{ id: string }>("POST", "/boards", { name, color, locale: localeOf(user.prefs.locale, deviceLocale()) }); if (made) { await sync(); onClose(); navigate(path(`/b/${made.id}`)); } }}>
        <Field label={s.boardName}><input autoFocus required maxLength={120} className="input w-full" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <div><p className="mb-2 text-sm font-medium">{s.color}</p><Swatches label={s.color} value={color} onChange={setColor} /></div>
        <div className="flex justify-end"><button className="btn btn-primary" disabled={!name.trim()}>{s.create}</button></div>
      </form></Dialog>
  );
}

function NewWorkspace({ onClose }: { onClose: () => void }) {
  const s = useS();
  const client = useQueryClient();
  const { user } = useMe();
  const [, navigate] = useLocation();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog label={s.newWorkspace} onClose={onClose}><DialogHead title={s.newWorkspace} onClose={onClose} />
      <form className="space-y-5 px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); try { const made = await api<{ id: string }>("POST", "/me/workspaces", { name, locale: localeOf(user.prefs.locale, deviceLocale()) }); await client.invalidateQueries({ queryKey: ["me"] }); onClose(); navigate(`/w/${made.id}`); } catch (failure) { setError(errorText(s, failure)); } }}>
        <Field label={s.name}><input autoFocus required maxLength={120} className="input w-full" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="flex justify-end"><button className="btn btn-primary" disabled={!name.trim()}>{s.create}</button></div>
      </form></Dialog>
  );
}
