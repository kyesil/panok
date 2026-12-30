import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'filter.dart';
import 'home.dart';
import 'notify_settings.dart';
import 'summaries.dart';

/// Someone's own page: their cards, what happened on the cards they follow, what they did, what it came to, what they want to hear of, and where they are signed in.
class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key, this.start = 0, this.summary = const {}});
  static const summaries = 3, notifications = 4, devices = 5;
  final int start;
  /// Which summary to begin with.
  final Map<String, String> summary;
  @override
  Widget build(BuildContext context) => DefaultTabController(length: 6, initialIndex: start, child: Scaffold(
    appBar: AppBar(
      title: Text(t('profile')),
      bottom: TabBar(
        isScrollable: true, tabAlignment: TabAlignment.start, dividerColor: context.shades.line, labelStyle: context.type.titleSmall, unselectedLabelStyle: context.type.titleSmall, unselectedLabelColor: context.shades.muted,
        tabs: [for (final name in [t('myCards'), t('followedEvents'), t('myActions'), t('summaries'), t('notifications'), t('devices')]) Tab(text: name)],
      ),
    ),
    body: TabBarView(children: [const _MyCards(), const _Happened('followed'), const _Happened('mine'), Summaries(asked: summary), const NotifySettings(), const _Devices()]),
  ));
}

class _Hint extends StatelessWidget {
  const _Hint(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(9, 7, 9, 5), child: Text(text, style: context.type.bodyMedium!.copyWith(color: context.shades.muted)));
}

class _MyCards extends StatefulWidget {
  const _MyCards();
  @override
  State<_MyCards> createState() => _MyCardsState();
}

class _MyCardsState extends State<_MyCards> with AutomaticKeepAliveClientMixin {
  String _status = 'open';
  int _limit = 60;
  @override
  bool get wantKeepAlive => true;
  @override
  Widget build(BuildContext context) {
    super.build(context);
    return Reading(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Hint(t('myCardsHint')),
      Padding(padding: const EdgeInsets.fromLTRB(8, 0, 8, 4), child: Segments(options: {'open': t('jobsOpen'), 'done': t('jobsDone'), 'all': t('jobsAll')}, value: _status, onChanged: (value) => setState(() { _status = value; _limit = 60; }))),
      Expanded(child: Watch(CardFilter(status: _status, sort: _status == 'open' ? 'due' : 'activity').path(session.base, limit: _limit, extra: {'involvedId': session.userId}), builder: (context, data, item) {
        final cards = (data['cards'] as List).cast<Json>().map(CardData.new).toList(), total = data['total'] as int;
        return RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(bottom: 16), children: [
          if (item.error != null) OfflineNote(item.error!),
          if (cards.isEmpty) Empty(t('noMyCards')) else Panel(child: Lines([for (final card in cards) CardRow(card, key: ValueKey(card.id))])),
          if (cards.length < total && _limit < 1000) Padding(padding: const EdgeInsets.all(6), child: OutlinedButton(onPressed: () => setState(() => _limit = (_limit + 100).clamp(0, 1000)), child: Text(t('showMore')))),
        ]));
      })),
    ]));
  }
}

class _Happened extends StatefulWidget {
  const _Happened(this.of);
  final String of;
  @override
  State<_Happened> createState() => _HappenedState();
}

class _HappenedState extends State<_Happened> with AutomaticKeepAliveClientMixin {
  static const _page = 40;
  final _older = <Json>[];
  bool _busy = false, _end = false;
  @override
  bool get wantKeepAlive => true;
  String get _path => '${session.base}/activity?of=${widget.of}&limit=$_page';
  Future<void> _loadMore(int last) async {
    setState(() => _busy = true);
    final page = await attempt<Object>(() async => await session.api.get('$_path&before=$last'));
    if (!mounted) return;
    setState(() { _busy = false; if (page is List) { _older.addAll(page.cast<Json>()); _end = page.length < _page; } });
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final mine = widget.of == 'mine';
    return Reading(child: Watch(_path, builder: (context, data, item) {
      final first = (data as List).cast<Json>(), known = {for (final entry in first) entry['id']};
      final all = [...first, ..._older.where((entry) => !known.contains(entry['id']))];
      return RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(bottom: 16), children: [
        if (item.error != null) OfflineNote(item.error!),
        if (mine) const SizedBox(height: 7) else _Hint(t('followedEventsHint')),
        if (all.isEmpty) Empty(t(mine ? 'noMyActions' : 'noFollowed'), hint: mine ? null : t('followingEmptyHint'))
        else Panel(child: Lines([for (final entry in all) ActivityRow(ActivityData(entry), key: ValueKey(entry['id']))])),
        if (!_end && first.length == _page) Padding(padding: const EdgeInsets.all(6), child: OutlinedButton(onPressed: _busy ? null : () => _loadMore(all.last['id'] as int), child: Text(t('showMore')))),
      ]));
    }));
  }
}

String stayText(int? days) => days == null ? t('stayForever') : days == 365 ? t('oneYear') : t('stayFor', days);

class _Devices extends StatelessWidget {
  const _Devices();
  static const _path = '/me/sessions', _days = [7, 30, 90, 180, 365];

  Future<void> _run(String method, String path, {Object? body, String? done}) async {
    final from = session;
    if (await attempt<Object>(() async => await from.api.call(method, path, body: body)) != null && done != null) toast(done);
    await from.resource(_path).refresh();
  }

  @override
  Widget build(BuildContext context) => Reading(child: Watch(_path, builder: (context, data, item) {
    final items = (data['items'] as List).cast<Json>(), days = data['mobileDays'] as int?;
    String nameOf(Json device) => device['device'] ?? t(device['client'] == 'mobile' ? 'unknownPhone' : 'unknownBrowser');
    return RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(bottom: 16), children: [
      if (item.error != null) OfflineNote(item.error!),
      _Hint(t('devicesHint')),
      Panel(child: Lines([
        for (final device in items) ListTile(
          contentPadding: const EdgeInsets.only(left: 8, right: 4), isThreeLine: true,
          leading: Icon(device['client'] == 'mobile' ? LucideIcons.smartphone : LucideIcons.monitor, size: 22),
          title: Text.rich(TextSpan(children: [TextSpan(text: nameOf(device)), if (device['current'] == true) TextSpan(text: ' (${t('thisDevice')})', style: TextStyle(color: context.colors.primary))])),
          subtitle: Text('${device['device'] == null ? '' : '${t(device['client'] == 'mobile' ? 'inApp' : 'inBrowser')} · '}${t('lastUsed', ago(parseDate(device['lastUsedAt'])))}\n${t('signedInOn', shortDate(parseDate(device['createdAt'])))} · ${device['expiresAt'] == null ? t('noEnd') : t('expires', shortDate(parseDate(device['expiresAt'])))}'),
          trailing: device['current'] == true ? null : IconButton(
            tooltip: '${t('endSession')}: ${nameOf(device)}', icon: Icon(LucideIcons.logOut, size: 19, color: context.colors.error),
            onPressed: () async { if (await confirm(context, title: t('endSession'), text: t('endSessionAsk', nameOf(device)), action: t('endSession'))) await _run('DELETE', '$_path/${device['id']}', done: t('sessionsEnded')); },
          ),
        ),
      ])),
      if (items.length > 1) Padding(padding: const EdgeInsets.fromLTRB(6, 6, 6, 0), child: OutlinedButton(
        style: OutlinedButton.styleFrom(foregroundColor: context.colors.error),
        onPressed: () async { if (await confirm(context, title: t('endOthers'), text: t('endOthersAsk'), action: t('endSession'))) await _run('DELETE', _path, done: t('sessionsEnded')); },
        child: Text(t('endOthers')),
      )),
      Heading(t('phoneSession')),
      Panel(child: ListTile(
        leading: const Icon(LucideIcons.timer, size: 21), title: Text(stayText(days)), subtitle: Text(t(days == null ? 'stayForeverHint' : 'phoneSessionHint')), trailing: const Icon(LucideIcons.chevronRight, size: 18),
        onTap: () => sheet<void>(context, title: t('phoneSession'), builder: (inner) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(padding: const EdgeInsets.fromLTRB(8, 0, 8, 4), child: Text(t('phoneSessionHint'), style: context.type.bodyMedium!.copyWith(color: context.shades.muted))),
          for (final choice in <int?>[...{..._days, ?days}.toList()..sort(), null]) ListTile(title: Text(stayText(choice)), subtitle: choice == null ? Text(t('stayForeverHint')) : null, selected: choice == days, trailing: choice == days ? const Icon(LucideIcons.check, size: 18) : null, onTap: () { Navigator.pop(inner); if (choice != days) _run('PATCH', _path, body: {'mobileDays': choice}, done: t('saved')); }),
        ])),
      )),
    ]));
  }));
}
