import 'dart:async';

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'home.dart';

/// Everything that happened in the workspace, by when, by whom, where and what.
class EventsScreen extends StatefulWidget {
  const EventsScreen({super.key});
  @override
  State<EventsScreen> createState() => _EventsScreenState();
}

class _EventsScreenState extends State<EventsScreen> {
  final _text = TextEditingController(), _older = <Json>[];
  Timer? _wait;
  String _query = '';
  Set<String> _who = const {}, _boards = const {}, _kinds = const {};
  /// Whole days, the last one included.
  DateTimeRange? _days;
  bool _busy = false, _end = false;
  @override
  void dispose() { _wait?.cancel(); _text.dispose(); super.dispose(); }

  DateTime get _today { final now = DateTime.now(); return DateTime(now.year, now.month, now.day); }
  bool get _active => _query.isNotEmpty || _who.isNotEmpty || _boards.isNotEmpty || _kinds.isNotEmpty || _days != null;
  String get _path {
    final days = _days;
    return '${session.base}/events?${Uri(queryParameters: {
      'limit': '50', if (_query.isNotEmpty) 'q': _query, if (_who.isNotEmpty) 'actorIds': _who.join(','), if (_boards.isNotEmpty) 'boardIds': _boards.join(','), if (_kinds.isNotEmpty) 'kinds': _kinds.join(','),
      if (days != null) ...{'from': days.start.toUtc().toIso8601String(), 'to': DateTime(days.end.year, days.end.month, days.end.day + 1).toUtc().toIso8601String()},
    }).query}';
  }
  void _set(VoidCallback change) => setState(() { change(); _older.clear(); _end = false; });
  void _clear() { _wait?.cancel(); _text.clear(); _set(() { _query = ''; _who = _boards = _kinds = const {}; _days = null; }); }

  Future<void> _loadMore(int last) async {
    setState(() => _busy = true);
    final asked = _path, page = await attempt<Object>(() async => await session.api.get('$asked&before=$last'));
    if (!mounted) return;
    setState(() { _busy = false; if (page is Map && asked == _path) { _older.addAll((page['items'] as List).cast<Json>()); _end = page['more'] != true; } });
  }

  DateTimeRange _last(int days) => DateTimeRange(start: DateTime(_today.year, _today.month, _today.day + 1 - days), end: _today);
  String get _range {
    final days = _days;
    if (days == null) return t('dateRange');
    for (final (count, name) in const [(1, 'today'), (7, 'lastDays'), (30, 'last30Days')]) { if (days == _last(count)) return t(name); }
    return days.start == days.end ? shortDate(days.start) : '${shortDate(days.start)} – ${shortDate(days.end)}';
  }
  Future<void> _chooseDays() => sheet<void>(context, title: t('dateRange'), builder: (inner) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final (count, name) in const [(1, 'today'), (7, 'lastDays'), (30, 'last30Days')]) ListTile(title: Text(t(name)), selected: _days == _last(count), trailing: _days == _last(count) ? const Icon(LucideIcons.check, size: 18) : null, onTap: () { Navigator.pop(inner); _set(() => _days = _last(count)); }),
    ListTile(title: Text(t('chooseDays')), trailing: const Icon(LucideIcons.chevronRight, size: 18), onTap: () async {
      Navigator.pop(inner);
      final days = await showDateRangePicker(context: context, initialDateRange: _days, firstDate: DateTime(_today.year - 5), lastDate: _today, saveText: t('done'));
      if (days != null && mounted) _set(() => _days = DateTimeRange(start: DateTime(days.start.year, days.start.month, days.start.day), end: DateTime(days.end.year, days.end.month, days.end.day)));
    }),
  ]));

  Future<void> _choose(String title, Map<String, String> options, Set<String> Function() chosen, void Function(Set<String>) apply) => sheet<void>(context, title: title, tall: options.length > 8, builder: (_) => StatefulBuilder(builder: (context, refresh) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final MapEntry(:key, value: name) in options.entries) CheckboxListTile(value: chosen().contains(key), title: Text(name), onChanged: (on) { _set(() => apply(on == true ? {...chosen(), key} : ({...chosen()}..remove(key)))); refresh(() {}); }),
  ])));

  Widget _chip(String name, {required bool on, required VoidCallback open, required VoidCallback clear}) => Padding(padding: const EdgeInsets.only(right: 4), child: InputChip(
    label: Text(name), selected: on, showCheckmark: false, onPressed: open, onDeleted: on ? clear : null, deleteIcon: const Icon(LucideIcons.x, size: 15), deleteButtonTooltipMessage: '${t('remove')}: $name',
    backgroundColor: context.colors.surface, selectedColor: context.hue('sage').ground, side: BorderSide(color: on ? context.colors.primary : context.shades.line), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
    labelStyle: context.type.bodyMedium!.copyWith(color: on ? context.hue('sage').ink : null, fontWeight: on ? FontWeight.w600 : FontWeight.w400),
  ));
  String _several(String title, Map<String, String> options, Set<String> chosen) { final names = [for (final id in options.keys) if (chosen.contains(id)) options[id]!]; return names.isEmpty ? title : names.length == 1 ? names.first : '${names.first} +${names.length - 1}'; }

  String _dayName(DateTime day) => switch (dayDistance(day)) { 0 => t('today'), -1 => t('yesterday'), _ => shortDate(day) };

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: session, builder: (context, _) {
    final people = {for (final member in ws.members) member.id: member.name}, boards = {for (final board in ws.boards) board.id: board.name}, kinds = {for (final kind in eventKinds.keys) kind: t('eventKinds.$kind')};
    Widget many(String title, Map<String, String> options, Set<String> Function() chosen, void Function(Set<String>) apply) => _chip(_several(title, options, chosen()), on: chosen().isNotEmpty, open: () => _choose(title, options, chosen, apply), clear: () => _set(() => apply(const {})));
    return Scaffold(
      appBar: AppBar(title: Text(t('events')), actions: [if (_active) TextButton(onPressed: _clear, child: Text(t('clearAll')))]),
      body: Reading(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(8, 2, 8, 2), child: TextField(
          controller: _text, textInputAction: TextInputAction.search, maxLength: 200, decoration: InputDecoration(hintText: t('findEvents'), counterText: '', prefixIcon: const Icon(LucideIcons.search, size: 19), suffixIcon: _text.text.isEmpty ? null : IconButton(tooltip: t('remove'), icon: const Icon(LucideIcons.x, size: 18), onPressed: () { _wait?.cancel(); _text.clear(); _set(() => _query = ''); })),
          // Asks once someone has stopped typing.
          onChanged: (value) { setState(() {}); _wait?.cancel(); _wait = Timer(const Duration(milliseconds: 350), () { if (mounted && value.trim() != _query) _set(() => _query = value.trim()); }); },
        )),
        SizedBox(height: 48, child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 8), children: [
          _chip(_range, on: _days != null, open: _chooseDays, clear: () => _set(() => _days = null)),
          if (people.length > 1) many(t('person'), people, () => _who, (who) => _who = who),
          if (boards.length > 1) many(t('board'), boards, () => _boards, (boards) => _boards = boards),
          many(t('eventKind'), kinds, () => _kinds, (kinds) => _kinds = kinds),
        ])),
        Expanded(child: Watch(_path, builder: (context, data, item) {
          final first = (data['items'] as List).cast<Json>(), known = {for (final entry in first) entry['id']};
          final all = [...first, ..._older.where((entry) => !known.contains(entry['id']))].map(ActivityData.new).toList();
          final days = <(DateTime, List<ActivityData>)>[];
          for (final entry in all) { final at = entry.createdAt.toLocal(), day = DateTime(at.year, at.month, at.day); if (days.lastOrNull?.$1 == day) { days.last.$2.add(entry); } else { days.add((day, [entry])); } }
          return RefreshIndicator(onRefresh: item.refresh, child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 16), children: [
            if (item.error != null) OfflineNote(item.error!),
            if (all.isEmpty) Empty(t(_active ? 'eventsNone' : 'noActivity')),
            for (final (day, entries) in days) ...[Heading(_dayName(day)), Panel(child: Lines([for (final entry in entries) ActivityRow(entry, key: ValueKey(entry.json['id']))]))],
            if (data['more'] == true && !_end) Padding(padding: const EdgeInsets.all(6), child: OutlinedButton(onPressed: _busy ? null : () => _loadMore(all.last.json['id'] as int), child: Text(t('showMore')))),
          ]));
        })),
      ])),
    );
  });
}
