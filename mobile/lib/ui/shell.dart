import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/theme.dart';
import 'ask.dart';
import 'boards.dart';
import 'cards.dart';
import 'common.dart';
import 'create.dart';
import 'home.dart';
import 'inbox.dart';
import 'organizations.dart';
import 'profile.dart';
import 'settings.dart';

final tab = ValueNotifier(0);

class Shell extends StatelessWidget {
  const Shell({super.key});
  @override
  Widget build(BuildContext context) => ValueListenableBuilder(valueListenable: tab, builder: (context, at, _) {
    if (session.workspace == null) {
      final failed = session.workspaceId == null ? session.resource('/me').error : session.resource(session.base).error;
      return Scaffold(body: SafeArea(child: failed == null ? const Bones() : Empty(errorText(failed), action: t('retry'), onAction: () => session.start())));
    }
    final unread = session.unread;
    final wide = isWide(context);
    final places = [(LucideIcons.house, t('home'), 0), (LucideIcons.layoutGrid, t('boards'), 0), (LucideIcons.layers, t('cards'), 0), (LucideIcons.bell, t('inbox'), unread)];
    Widget mark(IconData icon, int badge) => Badge(isLabelVisible: badge > 0, label: Text(badge > 99 ? '99+' : '$badge'), backgroundColor: context.colors.error, textColor: context.colors.onError, child: Icon(icon));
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
            destinations: [for (final (icon, name, badge) in places) NavigationRailDestination(icon: mark(icon, badge), label: Text(name), padding: const EdgeInsets.symmetric(vertical: 6))],
          )),
          // Keyed: turning the tablet keeps what is open and how far it was scrolled.
          Expanded(key: const ValueKey('views'), child: Reading(width: 1080, child: IndexedStack(key: ValueKey(session.base), index: at, children: [for (final (i, view) in [HomeView(), BoardsView(), CardsView(), InboxView()].indexed) _Kept(shown: at == i, child: view)]))),
        ])),
        floatingActionButton: at == 3 ? null : FloatingActionButton(onPressed: () => createCard(context), tooltip: t('addCard'), elevation: 2, backgroundColor: context.colors.primary, foregroundColor: context.colors.onPrimary, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)), child: const Icon(LucideIcons.plus)),
        bottomNavigationBar: wide ? null : DecoratedBox(decoration: BoxDecoration(border: Border(top: BorderSide(color: context.shades.line))), child: NavigationBar(
          selectedIndex: at, onDestinationSelected: (next) => tab.value = next,
          destinations: [for (final (icon, name, badge) in places) NavigationDestination(icon: mark(icon, badge), label: name)],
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

/// The top of every main screen: its name, search and the account.
class Head extends StatelessWidget {
  const Head(this.title, {super.key, this.tools = const []});
  final String title;
  final List<Widget> tools;
  @override
  Widget build(BuildContext context) => Column(mainAxisSize: MainAxisSize.min, children: [_bar(context), const SyncLine()]);

  Widget _bar(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(16, 10, 6, 6), child: Row(children: [
    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Semantics(header: true, child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.headlineMedium)),
      if (session.workspaces.length > 1) Text(ws.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall),
    ])),
    ...tools,
    IconButton(onPressed: () => navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => const SearchScreen())), tooltip: t('searchShort'), icon: const Icon(LucideIcons.search)),
    IconButton(onPressed: () => _menu(context), tooltip: t('account'), icon: Avatar(id: session.userId, name: session.account.name, size: 30)),
  ]));

  void _menu(BuildContext context) => sheet<void>(context, title: session.account.name, builder: (inner) {
    void go(Widget page) { Navigator.pop(inner); navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => page)); }
    Widget item(IconData icon, String text, VoidCallback run, {String? under, Widget? end}) => ListTile(leading: Icon(icon, size: 21), title: Text(text), subtitle: under == null ? null : Text(under), trailing: end, onTap: run);
    const mark = Icon(LucideIcons.check, size: 18);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (onPhone) item(LucideIcons.cloudUpload, t('signInAndSync'), () { Navigator.pop(inner); accounts.startAdding(); }, under: t('signInAndSyncHint'))
      else ...[
      Heading(t('workspaces')),
      for (final one in session.workspaces) item(LucideIcons.users, one['name'], () { Navigator.pop(inner); session.openWorkspace(one['id']); }, end: one['id'] == ws.id ? mark : null),
      item(LucideIcons.plus, t('newWorkspace'), () async {
        final name = await askText(inner, title: t('newWorkspace'), hint: t('name'), action: t('create'));
        if (name == null) return;
        final made = await attempt<Object>(() async => await session.api.call('POST', '/me/workspaces', body: {'name': name, 'locale': language}));
        if (made is Map) { if (inner.mounted) Navigator.pop(inner); await session.resource('/me').refresh(); await session.openWorkspace(made['id']); }
      }),
      ],
      const Divider(),
      if (!onPhone) item(LucideIcons.sparkles, t('askPanok'), () => go(const AskScreen())),
      if (!onPhone) item(LucideIcons.user, t('profile'), () => go(const ProfileScreen())),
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
