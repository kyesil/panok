import 'package:material_ui/material_ui.dart';

import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/session.dart' show noticesPath;
import '../core/theme.dart';
import 'cards.dart';
import 'common.dart';
import 'events.dart';
import 'filter.dart';
import 'inbox.dart';
import 'shell.dart';

/// A queue, not a dashboard: what is late comes first, whichever side of the work you are on.
class HomeView extends StatelessWidget {
  const HomeView({super.key});

  /// Under everything that is open, only the latest of what is finished.
  static const _doneInAll = 15;

  static List<(String, List<CardData>, bool)> _groups(Json data, String side) {
    List<CardData> list(String key) => (data[key] as List).cast<Json>().map(CardData.new).toList();
    if (side == 'done') {
      final done = list('done');
      List<CardData> aged(int from, int to) => done.where((card) { final age = -dayDistance(card.completedAt ?? card.lastActivityAt); return age >= from && age <= to; }).toList();
      return [(t('today'), aged(-9999, 0), false), (t('lastDays'), aged(1, 6), false), (t('earlier'), aged(7, 99999), false)];
    }
    if (side == 'following') {
      // Each job once, under its most pressing reason.
      final seen = <String>{};
      List<CardData> once(String key) => list(key).where((card) => seen.add(card.id)).toList();
      return [(t('overdue'), once('overdue'), true), (t('unassigned'), once('unassigned'), false), (t('stale'), once('stale'), false), (t('moving'), once('following'), false)];
    }
    final all = list(side == 'all' ? 'open' : 'assigned'), rest = all.where((card) => !isLate(card)).toList();
    List<CardData> within(int from, int to) => rest.where((card) { final due = card.dueAt; if (due == null) return false; final day = dayDistance(due); return day >= from && day <= to; }).toList();
    return [(t('overdue'), all.where(isLate).toList(), true), (t('today'), within(-9999, 0), false), (t('nextDays'), within(1, 7), false), (t('later'), within(8, 99999), false), (t('noDate'), rest.where((card) => card.dueAt == null).toList(), false)];
  }

  @override
  Widget build(BuildContext context) {
    // Not "posture", which phones up to 1.0.1 set: everything open is where people start.
    final chosen = session.prefs['homeTab'], side = const {'doing', 'following', 'done'}.contains(chosen) ? chosen as String : 'all';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Head(ws.name, place: false, onTitle: onPhone ? null : () => chooseWorkspace(context)),
      Padding(padding: const EdgeInsets.fromLTRB(8, 2, 8, 3), child: Segments(options: {'all': t('homeAll'), 'doing': t('doing'), 'following': t('following'), 'done': t('homeDone')}, value: side, onChanged: (value) => session.savePrefs({'homeTab': value}).ignore())),
      Expanded(child: ListenableBuilder(listenable: session.minute, builder: (context, _) => Watch('${session.base}/home', builder: (context, data, item) {
        // A server of an earlier version does not send everything that is open, or what is finished.
        final done = ((data['done'] as List?) ?? const []).cast<Json>().map(CardData.new).toList(), doneTotal = data['doneTotal'] as int? ?? 0;
        final groups = side == 'done' && data['done'] == null ? const <(String, List<CardData>, bool)>[] : _groups(data, side == 'all' && data['open'] == null ? 'doing' : side).where((group) => group.$2.isNotEmpty).toList();
        final recent = (data['recent'] as List).cast<Json>().map(ActivityData.new).take(12).toList();
        final news = ((session.resource(noticesPath).data?['items'] as List?) ?? const []).cast<Json>().map(NoticeData.new).where((note) => note.unread).take(3).toList();
        return RefreshIndicator(onRefresh: item.refresh, child: ListView(key: ValueKey(side), /* Each choice starts at its top. */ padding: const EdgeInsets.only(bottom: 76), children: [
          if (item.error != null) OfflineNote(item.error!),
          Halves(main: [
          if (side == 'done' && data['done'] == null) Empty(t('serverTooOld'))
          else if (groups.isEmpty && (side != 'all' || done.isEmpty)) Empty(t('${side}Empty'), hint: t('${side}EmptyHint')),
          for (final (title, cards, late) in groups) ...[
            Heading(title, count: cards.length, color: late ? context.colors.error : null),
            Panel(child: Lines([for (final card in cards) CardRow(card, key: ValueKey(card.id))])),
          ],
          if (side == 'all' && data['open'] != null && data['openTotal'] > (data['open'] as List).length) Padding(padding: const EdgeInsets.all(6), child: OutlinedButton(onPressed: () => tab.value = cardsTab, child: Text(t('showAllCards', data['openTotal'])))),
          if (side == 'all' && done.isNotEmpty) ...[
            Heading(t('homeDone'), count: doneTotal),
            Panel(child: Lines([for (final card in done.take(_doneInAll)) CardRow(card, key: ValueKey(card.id))])),
            if (doneTotal > _doneInAll) Padding(padding: const EdgeInsets.all(6), child: OutlinedButton(onPressed: () => session.savePrefs({'homeTab': 'done'}).ignore(), child: Text(t('showAllDone', doneTotal)))),
          ],
          if (side == 'done' && doneTotal > done.length) Padding(padding: const EdgeInsets.all(6), child: OutlinedButton(onPressed: () { askedFilter.value = const CardFilter(status: 'done', sort: 'moved'); tab.value = cardsTab; }, child: Text(t('showAllDone', doneTotal)))),
          ], side: [
          if (news.isNotEmpty) ...[Heading(t('aboutMe'), trailing: TextButton(onPressed: () => navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => const InboxScreen())), child: Text(t('all')))), Panel(child: Lines([for (final note in news) NoticeRow(note)]))],
          if (recent.isNotEmpty) ...[Heading(t('recent'), trailing: TextButton(onPressed: () => navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => const EventsScreen())), child: Text(t('all')))), Panel(child: Lines([for (final item in recent) ActivityRow(item)]))],
          ]),
        ]));
      }))),
    ]);
  }
}

class OfflineNote extends StatelessWidget {
  const OfflineNote(this.error, {super.key});
  final Object error;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(9, 5, 9, 0), child: Semantics(liveRegion: true, child: Text('$error'.contains('offline') ? t('offlineShown') : errorText(error), style: context.type.bodySmall!.copyWith(color: context.shades.warning))));
}

class ActivityRow extends StatelessWidget {
  const ActivityRow(this.item, {super.key, this.link = true});
  final ActivityData item;
  final bool link;
  @override
  Widget build(BuildContext context) => InkWell(
    onTap: link ? () => openCard(item.cardId) : null,
    child: Padding(padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 5), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Avatar(id: item.actorId, name: item.actor ?? '?', size: 26), const SizedBox(width: 5),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text.rich(TextSpan(children: [
          TextSpan(text: '${item.actor?.split(' ').first ?? 'Panok'} '),
          if (!link) TextSpan(text: describeLine(item.type, item.data))
          else if (describeOnCard(item.type, item.data) case (final before, final after)) ...[
            if (before.isNotEmpty) TextSpan(text: '$before '), TextSpan(text: item.cardTitle, style: const TextStyle(fontWeight: FontWeight.w600)), if (after.isNotEmpty) TextSpan(text: ' $after'),
          ],
        ]), maxLines: 3, overflow: TextOverflow.ellipsis),
        Text([if (link) ?ws.board(item.boardId)?.name, ago(item.createdAt)].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall),
      ])),
    ])),
  );
}

/// Two or three choices, all visible.
class Segments extends StatelessWidget {
  const Segments({super.key, required this.options, required this.value, required this.onChanged});
  final Map<String, String> options;
  final String value;
  final ValueChanged<String> onChanged;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(2), decoration: BoxDecoration(color: context.colors.onSurface.withValues(alpha: .07), borderRadius: BorderRadius.circular(10)),
    child: Row(children: [for (final MapEntry(:key, value: name) in options.entries) Expanded(flex: options.length > 3 ? name.length + 4 : 1, /* Four only fit when a longer name gets more room. */ child: Semantics(button: true, selected: key == value, child: GestureDetector(
      behavior: HitTestBehavior.opaque, onTap: () => onChanged(key),
      child: AnimatedContainer(
        duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 180), curve: Curves.easeOutCubic, constraints: const BoxConstraints(minHeight: 36), alignment: Alignment.center, padding: const EdgeInsets.symmetric(horizontal: 3),
        decoration: BoxDecoration(borderRadius: BorderRadius.circular(8), color: key == value ? (context.shades.dark ? context.colors.onSurface.withValues(alpha: .18) : context.colors.surface) : Colors.transparent),
        child: Text(name, textAlign: TextAlign.center, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.labelLarge!.copyWith(fontSize: 14, color: key == value ? null : context.shades.muted)),
      ),
    )))]),
  );
}
