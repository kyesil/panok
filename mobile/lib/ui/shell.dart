import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'ask.dart';
import 'boards.dart';
import 'cards.dart';
import 'common.dart';
import 'create.dart';
import 'files.dart';
import 'home.dart';
import 'events.dart';
import 'inbox.dart';
import 'organizations.dart';
import 'profile.dart';
import 'search.dart';
import 'settings.dart';

const homeTab = 0, boardsTab = 1, askTab = 2, cardsTab = 3, filesTab = 4;
final tab = ValueNotifier(homeTab);

class Shell extends StatelessWidget {
  const Shell({super.key});
  @override
  Widget build(BuildContext context) => ValueListenableBuilder(valueListenable: tab, builder: (context, at, _) {
    if (session.workspace == null) {
      final failed = session.workspaceId == null ? session.resource('/me').error : session.resource(session.base).error;
      return Scaffold(body: SafeArea(child: failed == null ? const Bones() : Empty(errorText(failed), action: t('retry'), onAction: () => session.start())));
    }
    final wide = isWide(context);
    final places = [(LucideIcons.house, t('home')), (LucideIcons.layoutGrid, t('boards')), (LucideIcons.sparkles, t('askPanok')), (LucideIcons.layers, t('cardsFound')), (LucideIcons.folderOpen, t('files'))];
    // What the round button adds belongs to the screen it is on. Columns and the question box have their own place to write.
    final board = lastBoard();
    final add = switch (at) {
      homeTab || cardsTab => (t('addCard'), () => createCard(context)),
      boardsTab when board != null && session.prefs['view:${board.id}'] == 'list' => (t('addCard'), () => createCard(context, boardId: board.id)),
      filesTab => (t('addFile'), () => addFiles(context)),
      _ => null,
    };
    Widget view(int i) => switch (i) { homeTab => HomeView(), boardsTab => BoardsView(), askTab => AskView(), cardsTab => CardsView(), _ => FilesView() };
    return PopScope(
      canPop: at == 0, onPopInvokedWithResult: (popped, _) { if (!popped) tab.value = 0; },
      child: Scaffold(
        // Keyed by workspace: nothing of the previous one may stay on screen.
        // Not const: these draw names and choices of the session, and must follow when it changes.
        body: SafeArea(bottom: false, child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (wide) DecoratedBox(decoration: BoxDecoration(border: Border(right: BorderSide(color: context.shades.line))), child: NavigationRail(
            selectedIndex: at, onDestinationSelected: (next) => tab.value = next, labelType: NavigationRailLabelType.all, backgroundColor: context.colors.surface, indicatorColor: Colors.transparent, minWidth: 88,
            selectedIconTheme: IconThemeData(size: 23, color: context.colors.primary), unselectedIconTheme: IconThemeData(size: 23, color: context.shades.muted),
            selectedLabelTextStyle: context.type.labelMedium!.copyWith(color: context.colors.primary), unselectedLabelTextStyle: context.type.labelMedium!.copyWith(color: context.shades.muted),
            destinations: [for (final (icon, name) in places) NavigationRailDestination(icon: Icon(icon), label: Text(name), padding: const EdgeInsets.symmetric(vertical: 3))],
          )),
          // Keyed: turning the tablet keeps what is open and how far it was scrolled.
          Expanded(key: const ValueKey('views'), child: IndexedStack(key: ValueKey(session.base), index: at, sizing: StackFit.expand, children: [for (var i = 0; i < places.length; i++) _Kept(shown: at == i, child: i == boardsTab ? view(i) : Reading(width: 1080, child: view(i)))])),
        ])),
        floatingActionButton: add == null ? null : FloatingActionButton(onPressed: add.$2, tooltip: add.$1, elevation: 2, backgroundColor: context.colors.primary, foregroundColor: context.colors.onPrimary, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)), child: const Icon(LucideIcons.plus)),
        bottomNavigationBar: wide ? null : DecoratedBox(decoration: BoxDecoration(border: Border(top: BorderSide(color: context.shades.line))), child: NavigationBar(
          selectedIndex: at, onDestinationSelected: (next) => tab.value = next,
          destinations: [for (final (icon, name) in places) NavigationDestination(icon: Icon(icon), label: name)],
        )),
      ),
    );
  });
}

/// Built when first visited, then kept with its scroll position. Hidden tabs do not poll.
class _Kept extends StatefulWidget {
  const _Kept({required this.shown, required this.child});
  final bool shown;
  final Widget child;
  @override
  State<_Kept> createState() => _KeptState();
}
class _KeptState extends State<_Kept> {
  late bool _visited = widget.shown;
  @override
  Widget build(BuildContext context) { _visited |= widget.shown; return _visited ? TickerMode(enabled: widget.shown, child: widget.child) : const SizedBox(); }
}

/// The top of every main screen: its name, search, what is new and the account.
/// With [onTitle] the name is a choice, and an arrow beside it says so.
class Head extends StatelessWidget {
  const Head(this.title, {super.key, this.tools = const [], this.onTitle, this.lead, this.place = true, this.search = true});
  final String title;
  final List<Widget> tools;
  final VoidCallback? onTitle;
  final Widget? lead;
  /// The workspace below the name, and the search.
  final bool place, search;
  @override
  Widget build(BuildContext context) => Column(mainAxisSize: MainAxisSize.min, children: [_bar(context), const SyncLine()]);

  /// Side by side they leave more room for the name.
  static final _near = IconButton.styleFrom(fixedSize: const Size(40, 48), minimumSize: const Size(40, 48), padding: EdgeInsets.zero, tapTargetSize: MaterialTapTargetSize.shrinkWrap);

  Widget _bar(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(8, 5, 3, 3), child: Row(children: [
    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (onTitle == null) name(context) else Semantics(button: true, child: InkWell(borderRadius: BorderRadius.circular(8), onTap: onTitle, child: ConstrainedBox(constraints: const BoxConstraints(minHeight: 44), child: Row(mainAxisSize: MainAxisSize.min, children: [
        ?lead, Flexible(child: name(context)), const SizedBox(width: 2), Icon(LucideIcons.chevronDown, size: 20, color: context.shades.muted),
      ])))),
      if (place && session.workspaces.length > 1) Text(ws.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall),
    ])),
    ...tools,
    if (search) const SearchButton(),
    IconButton(onPressed: () => navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => const EventsScreen())), tooltip: t('events'), style: _near, icon: const Icon(LucideIcons.history)),
    IconButton(style: _near, onPressed: () => navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => const InboxScreen())), tooltip: session.unread > 0 ? '${t('inbox')} (${session.unread})' : t('inbox'),
      icon: Badge(isLabelVisible: session.unread > 0, label: Text(session.unread > 99 ? '99+' : '${session.unread}'), backgroundColor: context.colors.error, textColor: context.colors.onError, child: const Icon(LucideIcons.bell))),
    IconButton(onPressed: () => _menu(context), tooltip: t('account'), icon: Avatar(id: session.userId, name: session.account.name, size: 30)),
  ]));

  Widget name(BuildContext context) => Semantics(header: true, child: lead == null ? Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.headlineMedium) : Text(title, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.titleLarge!.copyWith(height: 1.12)));

  void _menu(BuildContext context) => sheet<void>(context, title: session.account.name, builder: (inner) {
    void go(Widget page) { Navigator.pop(inner); navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => page)); }
    Widget item(IconData icon, String text, VoidCallback run, {String? under, Widget? end}) => ListTile(leading: Icon(icon, size: 21), title: Text(text), subtitle: under == null ? null : Text(under), trailing: end, onTap: run);
    const mark = Icon(LucideIcons.check, size: 18);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (onPhone) item(LucideIcons.cloudUpload, t('signInAndSync'), () { Navigator.pop(inner); accounts.startAdding(); }, under: t('signInAndSyncHint'))
      else item(LucideIcons.user, t('profile'), () => go(const ProfileScreen())),
      item(LucideIcons.building2, t('organizations'), () => go(const OrganizationsScreen())),
      item(LucideIcons.settings, t('settings'), () => go(const SettingsScreen())),
      if (accounts.list.length > 1) ...[
        Heading(t('accounts')),
        for (final account in accounts.list) ListTile(leading: Avatar(id: account.userId, name: account.name), title: Text(account.name), subtitle: Text('${placeOf(account)}${account.token == null ? ' · ${t('signedOut')}' : ''}'), trailing: account == accounts.session?.account ? mark : null, onTap: () { Navigator.pop(inner); accounts.use(account); }),
      ],
      if (!onPhone) ...[
      const Divider(),
      item(LucideIcons.userPlus, t('addAccount'), () { Navigator.pop(inner); accounts.startAdding(); }),
      item(LucideIcons.logOut, t('signOut'), () async { if (await askSignOut(inner)) { if (inner.mounted) Navigator.pop(inner); await accounts.signOut(); } }),
      ],
    ]);
  });
}

class SearchButton extends StatelessWidget {
  const SearchButton({super.key});
  @override
  Widget build(BuildContext context) => IconButton(onPressed: openSearch, tooltip: t('searchShort'), icon: const Icon(LucideIcons.search));
}
void openSearch() => navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => const SearchScreen()));

/// The workspaces of this account, from the name at the top of the home screen.
void chooseWorkspace(BuildContext context) => sheet<void>(context, title: t('workspaces'), builder: (inner) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
  for (final one in session.workspaces) ListTile(leading: const Icon(LucideIcons.users, size: 21), title: Text(one['name']), trailing: one['id'] == ws.id ? const Icon(LucideIcons.check, size: 18) : null, onTap: () { Navigator.pop(inner); session.openWorkspace(one['id']); }),
  ListTile(leading: const Icon(LucideIcons.plus, size: 21), title: Text(t('newWorkspace')), onTap: () async {
    final name = await askText(inner, title: t('newWorkspace'), hint: t('name'), action: t('create'));
    if (name == null) return;
    final made = await attempt<Object>(() async => await session.api.call('POST', '/me/workspaces', body: {'name': name, 'locale': language}));
    if (made is Map) { if (inner.mounted) Navigator.pop(inner); await session.resource('/me').refresh(); await session.openWorkspace(made['id']); }
  }),
]));

/// The board left last in this workspace; the first one when there is none, or it is gone.
BoardData? lastBoard() => ws.boards.where((board) => board.id == session.prefs['board:${ws.id}']).firstOrNull ?? ws.boards.firstOrNull;
