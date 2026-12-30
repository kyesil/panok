import 'package:material_ui/material_ui.dart';

import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/session.dart' show noticesPath;
import '../core/theme.dart';
import 'common.dart';
import 'home.dart';
import 'profile.dart';

/// Opens what a notification is about, in the workspace it came from: a card, or a summary.
Future<void> openNotice({required String workspaceId, String? cardId, Map<String, String>? summary}) async {
  if (session.workspaceId != workspaceId) await session.openWorkspace(workspaceId);
  if (session.workspace == null) return;
  if (cardId != null) { openCard(cardId); } else if (summary != null) { await navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => ProfileScreen(start: ProfileScreen.summaries, summary: summary))); }
}

class NoticeRow extends StatelessWidget {
  const NoticeRow(this.note, {super.key});
  final NoticeData note;
  @override
  Widget build(BuildContext context) => InkWell(
    onTap: () { if (note.cardId == null && note.unread) session.markRead(ids: [note.id]); openNotice(workspaceId: note.workspaceId, cardId: note.cardId, summary: note.summary); },
    child: Padding(padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 6), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Avatar(id: note.actorId, name: note.actor ?? '?', size: 32), const SizedBox(width: 6),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(describeNotice(note.type, note.data), style: context.type.bodyMedium!.copyWith(fontWeight: note.unread ? FontWeight.w600 : FontWeight.w400)),
        if (note.data['excerpt'] != null) Padding(padding: const EdgeInsets.only(top: 2), child: Text('“${note.data['excerpt']}”', maxLines: 2, overflow: TextOverflow.ellipsis)),
        Padding(padding: const EdgeInsets.only(top: 2), child: Text([?note.cardTitle, note.workspaceId == session.workspaceId && note.boardName != null ? note.boardName! : note.workspaceName, ago(note.createdAt)].join(' · '), maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.bodySmall)),
      ])),
      if (note.unread) Padding(padding: const EdgeInsets.only(left: 4, top: 3), child: Semantics(label: t('unreadOnly'), child: Container(width: 8, height: 8, decoration: BoxDecoration(color: context.colors.primary, shape: BoxShape.circle)))),
    ])),
  );
}

/// Behind the bell, over whatever was open.
class InboxScreen extends StatefulWidget {
  const InboxScreen({super.key});
  @override
  State<InboxScreen> createState() => _InboxScreenState();
}

class _InboxScreenState extends State<InboxScreen> {
  final _older = <NoticeData>[];
  bool _more = false, _end = false, _unread = false;
  String get _path => '$noticesPath${_unread ? '&unread=true' : ''}';
  Future<void> _loadMore(NoticeData last) async {
    setState(() => _more = true);
    final asked = _path;
    final page = await attempt<Object>(() async => await session.api.get('$asked&before=${last.createdAt.toUtc().toIso8601String()}'));
    if (!mounted) return;
    setState(() { _more = false; if (page is Map && asked == _path) { final items = (page['items'] as List).cast<Json>(); _older.addAll(items.map(NoticeData.new)); _end = items.length < 50; } });
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: session, builder: (context, _) => Scaffold(appBar: AppBar(title: Text(t('inbox')), actions: [if (session.unread > 0) TextButton(onPressed: () => session.markRead(all: true), child: Text(t('markAllRead')))]), body: Reading(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Padding(padding: const EdgeInsets.fromLTRB(8, 2, 8, 2), child: Segments(options: {'all': t('all'), 'unread': t('unreadOnly')}, value: _unread ? 'unread' : 'all', onChanged: (value) => setState(() { _unread = value == 'unread'; _older.clear(); _end = false; }))),
    Expanded(child: Watch(_path, key: ValueKey(_path), builder: (context, data, item) {
      final first = (data['items'] as List).cast<Json>().map(NoticeData.new).toList(), known = {for (final note in first) note.id};
      final all = [...first, ..._older.where((note) => !known.contains(note.id))];
      return RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(top: 2, bottom: 12), children: [
        if (all.isEmpty) Empty(t('inboxEmpty'), hint: t('inboxEmptyHint')) else Panel(child: Lines([for (final note in all) NoticeRow(note)])),
        if (first.length >= 50 && !_end) Padding(padding: const EdgeInsets.all(6), child: OutlinedButton(onPressed: _more ? null : () => _loadMore(all.last), child: Text(t('showMore')))),
      ]));
    })),
  ]))));
}
