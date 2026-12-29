import 'package:material_ui/material_ui.dart';

import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'inbox.dart';
import 'shell.dart';

/// A queue, not a dashboard: what is late comes first, whichever side of the work you are on.
class HomeView extends StatelessWidget {
  const HomeView({super.key});

  static List<(String, List<CardData>, bool)> _groups(Json data, bool following) {
    List<CardData> list(String key) => (data[key] as List).cast<Json>().map(CardData.new).toList();
    if (following) {
      // Each job once, under its most pressing reason.
      final seen = <String>{};
      List<CardData> once(String key) => list(key).where((card) => seen.add(card.id)).toList();
      return [(t('overdue'), once('overdue'), true), (t('unassigned'), once('unassigned'), false), (t('stale'), once('stale'), false), (t('moving'), once('following'), false)];
    }
    final all = list('assigned'), rest = all.where((card) => !isLate(card)).toList();
    List<CardData> within(int from, int to) => rest.where((card) { final due = card.dueAt; if (due == null) return false; final day = dayDistance(due); return day >= from && day <= to; }).toList();
    return [(t('overdue'), all.where(isLate).toList(), true), (t('today'), within(-9999, 0), false), (t('nextDays'), within(1, 7), false), (t('later'), within(8, 99999), false), (t('noDate'), rest.where((card) => card.dueAt == null).toList(), false)];
  }

  @override
  Widget build(BuildContext context) {
    final following = session.prefs['posture'] == 'following';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Head(t('home')),
      Padding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 6), child: Segments(options: {'doing': t('doing'), 'following': t('following')}, value: following ? 'following' : 'doing', onChanged: (value) => attempt(() async { await session.savePrefs({'posture': value}); return true; }))),
      Expanded(child: ListenableBuilder(listenable: session.minute, builder: (context, _) => Watch('${session.base}/home', builder: (context, data, item) {
        final groups = _groups(data, following).where((group) => group.$2.isNotEmpty).toList();
        final recent = (data['recent'] as List).cast<Json>().map(ActivityData.new).take(12).toList();
        final news = ((session.resource('/me/notifications').data?['items'] as List?) ?? const []).cast<Json>().map(NoticeData.new).where((note) => note.unread).take(3).toList();
        return RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(bottom: 96), children: [
          if (item.error != null) OfflineNote(item.error!),
          Halves(main: [
          if (groups.isEmpty) Empty(t(following ? 'followingEmpty' : 'doingEmpty'), hint: t(following ? 'followingEmptyHint' : 'doingEmptyHint')),
          for (final (title, cards, late) in groups) ...[
            Heading(title, count: cards.length, color: late ? context.colors.error : null),
            Panel(child: Lines([for (final card in cards) CardRow(card, key: ValueKey(card.id))])),
          ],
          ], side: [
          if (news.isNotEmpty) ...[Heading(t('aboutMe'), trailing: TextButton(onPressed: () => tab.value = 3, child: Text(t('all')))), Panel(child: Lines([for (final note in news) NoticeRow(note)]))],
          if (recent.isNotEmpty) ...[Heading(t('recent')), Panel(child: Lines([for (final item in recent) ActivityRow(item)]))],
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
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(18, 10, 18, 0), child: Semantics(liveRegion: true, child: Text('$error'.contains('offline') ? t('offlineShown') : errorText(error), style: context.type.bodySmall!.copyWith(color: context.shades.warning))));
}

class ActivityRow extends StatelessWidget {
  const ActivityRow(this.item, {super.key, this.link = true});
  final ActivityData item;
  final bool link;
  @override
  Widget build(BuildContext context) => InkWell(
    onTap: link ? () => openCard(item.cardId) : null,
    child: Padding(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Avatar(id: item.actorId, name: item.actor ?? '?', size: 26), const SizedBox(width: 10),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text.rich(TextSpan(children: [TextSpan(text: '${item.actor?.split(' ').first ?? 'Panok'} ', style: const TextStyle(fontWeight: FontWeight.w600)), TextSpan(text: item.type == 'comment.added' ? '“${describeActivity(item.type, item.data)}”' : describeActivity(item.type, item.data))]), maxLines: 2, overflow: TextOverflow.ellipsis),
        Text(link ? '${item.cardTitle} · ${ago(item.createdAt)}' : ago(item.createdAt), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall),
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
    padding: const EdgeInsets.all(3), decoration: BoxDecoration(color: context.colors.onSurface.withValues(alpha: .07), borderRadius: BorderRadius.circular(10)),
    child: Row(children: [for (final MapEntry(:key, value: name) in options.entries) Expanded(child: Semantics(button: true, selected: key == value, child: GestureDetector(
      behavior: HitTestBehavior.opaque, onTap: () => onChanged(key),
      child: AnimatedContainer(
        duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 180), curve: Curves.easeOutCubic, constraints: const BoxConstraints(minHeight: 40), alignment: Alignment.center, padding: const EdgeInsets.symmetric(horizontal: 6),
        decoration: BoxDecoration(borderRadius: BorderRadius.circular(8), color: key == value ? (context.shades.dark ? context.colors.onSurface.withValues(alpha: .18) : context.colors.surface) : Colors.transparent),
        child: Text(name, textAlign: TextAlign.center, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.labelLarge!.copyWith(fontSize: 14, color: key == value ? null : context.shades.muted)),
      ),
    )))]),
  );
}
