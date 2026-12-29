import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/theme.dart';
import 'common.dart';

/// What to show of a list of cards. Kept as plain values, so it can become an address.
class CardFilter {
  const CardFilter({this.q = '', this.who = const {}, this.labels = const {}, this.orgs = const {}, this.boards = const {}, this.due, this.status = 'open', this.sort = 'activity'});
  final String q, status, sort;
  final Set<String> who, labels, orgs, boards;
  final String? due;
  CardFilter copy({String? q, Set<String>? who, Set<String>? labels, Set<String>? orgs, Set<String>? boards, String? Function()? due, String? status, String? sort}) =>
      CardFilter(q: q ?? this.q, who: who ?? this.who, labels: labels ?? this.labels, orgs: orgs ?? this.orgs, boards: boards ?? this.boards, due: due == null ? this.due : due(), status: status ?? this.status, sort: sort ?? this.sort);
  int get active => who.length + labels.length + orgs.length + boards.length + (due == null ? 0 : 1);

  String path(String base, {int limit = 100, Map<String, String> extra = const {}}) {
    final query = {
      if (q.trim().isNotEmpty) 'q': q.trim(), if (who.isNotEmpty) 'assigneeIds': who.join(','), if (labels.isNotEmpty) 'labelIds': labels.join(','), if (orgs.isNotEmpty) 'organizationIds': orgs.join(','),
      if (boards.isNotEmpty) 'boardIds': boards.join(','), 'due': ?due, 'status': status, 'sort': sort, 'limit': '$limit', ...extra,
    };
    return '$base/cards?${query.entries.map((entry) => '${entry.key}=${Uri.encodeQueryComponent(entry.value)}').join('&')}';
  }
}

/// All filters in one sheet; the list behind it follows every tap.
Future<void> editFilter(BuildContext context, CardFilter start, ValueChanged<CardFilter> onChange, {bool board = false, bool sorts = true}) {
  var now = start;
  return sheet<void>(context, title: t('filters'), tall: true, builder: (context) => StatefulBuilder(builder: (context, setState) {
    void set(CardFilter next) { setState(() => now = next); onChange(next); }
    Widget group(String title, List<Widget> chips) => chips.isEmpty ? const SizedBox() : Padding(padding: const EdgeInsets.fromLTRB(16, 6, 16, 10), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: context.type.titleSmall), const SizedBox(height: 6), Wrap(spacing: 8, runSpacing: 2, children: chips)]));
    Widget many(String id, String name, Set<String> chosen, CardFilter Function(Set<String>) apply) => Pick(name, on: chosen.contains(id), onTap: () => set(apply(chosen.contains(id) ? ({...chosen}..remove(id)) : {...chosen, id})));
    Widget one(String value, String name, String current, CardFilter Function(String) apply) => Pick(name, on: value == current, onTap: () => set(apply(value)));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (!board) group(t('status'), [for (final (key, name) in [('open', 'stOpen'), ('done', 'stDone'), ('cancelled', 'stCancelled'), ('all', 'stAll')]) one(key, t(name), now.status, (value) => now.copy(status: value))]),
      group(t('person'), [many(session.userId, t('me'), now.who, (who) => now.copy(who: who)), for (final member in ws.members) if (member.id != session.userId) many(member.id, member.name, now.who, (who) => now.copy(who: who)), many('none', t('nobody'), now.who, (who) => now.copy(who: who))]),
      group(t('date'), [for (final (key, name) in [('overdue', 'overdue'), ('today', 'dueToday'), ('week', 'dueWeek'), ('any', 'dueAny'), ('none', 'dueNone')]) one(key, t(name), now.due ?? '', (value) => now.copy(due: () => now.due == value ? null : value))]),
      if (!board) group(t('board'), [for (final item in ws.boards) many(item.id, item.name, now.boards, (boards) => now.copy(boards: boards))]),
      group(t('labels'), [for (final item in ws.labels) many(item.id, item.name, now.labels, (labels) => now.copy(labels: labels))]),
      group(t('organization'), [for (final item in ws.organizations) many(item.id, item.name, now.orgs, (orgs) => now.copy(orgs: orgs))]),
      if (sorts) group(t('sort'), [for (final (key, name) in [if (board) ('position', 'soPosition'), ('activity', 'soActivity'), ('due', 'soDue'), ('moved', 'soMoved'), ('created', 'soCreated'), ('title', 'soTitle')]) one(key, t(name), now.sort, (value) => now.copy(sort: value))]),
      Padding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 16), child: Row(children: [
        Expanded(child: OutlinedButton(onPressed: now.active == 0 ? null : () => set(CardFilter(q: now.q, status: now.status, sort: now.sort)), child: Text(t('clearAll')))), const SizedBox(width: 10),
        Expanded(child: FilledButton(onPressed: () => Navigator.pop(context), child: Text(t('done')))),
      ])),
    ]);
  }));
}

class Pick extends StatelessWidget {
  const Pick(this.name, {super.key, required this.on, required this.onTap, this.hue});
  final String name;
  final bool on;
  final VoidCallback onTap;
  final Hue? hue;
  @override
  Widget build(BuildContext context) => FilterChip(
    label: Text(name), selected: on, onSelected: (_) => onTap(), showCheckmark: true, checkmarkColor: hue?.ink ?? context.colors.onPrimaryContainer, materialTapTargetSize: MaterialTapTargetSize.padded,
    backgroundColor: hue?.ground ?? context.colors.surface, selectedColor: hue?.ground ?? context.hue('sage').ground, side: BorderSide(color: on ? context.colors.primary : context.shades.line), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
    labelStyle: context.type.bodyMedium!.copyWith(color: hue?.ink ?? (on ? context.hue('sage').ink : null), fontWeight: on ? FontWeight.w600 : FontWeight.w400),
  );
}

class FilterButton extends StatelessWidget {
  const FilterButton({super.key, required this.filter, required this.onChange, this.board = false, this.sorts = true});
  final CardFilter filter;
  final ValueChanged<CardFilter> onChange;
  final bool board, sorts;
  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: t('filters'), onPressed: () => editFilter(context, filter, onChange, board: board, sorts: sorts),
    icon: Badge(isLabelVisible: filter.active > 0, label: Text('${filter.active}'), backgroundColor: context.colors.primary, textColor: context.colors.onPrimary, child: const Icon(LucideIcons.slidersHorizontal)),
  );
}
