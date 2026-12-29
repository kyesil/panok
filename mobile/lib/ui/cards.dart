import 'dart:async';

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'filter.dart';
import 'home.dart';
import 'organizations.dart';
import 'shell.dart';

/// Every card in the workspace, as a list or on a calendar.
class CardsView extends StatefulWidget {
  const CardsView({super.key});
  @override
  State<CardsView> createState() => _CardsViewState();
}

class _CardsViewState extends State<CardsView> {
  var _filter = const CardFilter();
  bool _calendar = false;
  int _limit = 100;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Head(t('cards')),
    Padding(padding: const EdgeInsets.fromLTRB(16, 4, 6, 4), child: Row(children: [
      Expanded(child: Segments(options: {'list': t('list'), 'calendar': t('calendar')}, value: _calendar ? 'calendar' : 'list', onChanged: (value) => setState(() => _calendar = value == 'calendar'))),
      FilterButton(filter: _filter, onChange: (next) => setState(() { _filter = next; _limit = 100; })),
    ])),
    Expanded(child: _calendar ? CalendarView(_filter) : Watch(_filter.path(session.base, limit: _limit), builder: (context, data, item) {
      final cards = (data['cards'] as List).cast<Json>().map(CardData.new).toList(), total = data['total'] as int;
      return RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(bottom: 96), children: [
        if (item.error != null) OfflineNote(item.error!),
        if (cards.isEmpty) Empty(t(_filter.active > 0 || _filter.status != 'open' ? 'noMatch' : 'noCards'), hint: _filter.active > 0 ? null : t('noCardsHint'))
        else ...[
          Padding(padding: const EdgeInsets.fromLTRB(18, 8, 18, 8), child: Text(cards.length < total ? t('countSome', cards.length, total) : countText(total), style: context.type.bodySmall)),
          Panel(child: Lines([for (final card in cards) CardRow(card, key: ValueKey(card.id))])),
          if (cards.length < total && _limit < 1000) Padding(padding: const EdgeInsets.all(12), child: OutlinedButton(onPressed: () => setState(() => _limit = (_limit + 200).clamp(0, 1000)), child: Text(t('showMore')))),
        ],
      ]));
    })),
  ]);
}

class CalendarView extends StatefulWidget {
  const CalendarView(this.filter, {super.key});
  final CardFilter filter;
  @override
  State<CalendarView> createState() => _CalendarViewState();
}

class _CalendarViewState extends State<CalendarView> {
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month), _day = dayOf(DateTime.now());
  void _go(int by) => setState(() { _month = DateTime(_month.year, _month.month + by); final now = DateTime.now(); _day = now.year == _month.year && now.month == _month.month ? dayOf(now) : _month; });

  @override
  Widget build(BuildContext context) {
    final start = DateTime(_month.year, _month.month, 2 - _month.weekday), last = DateTime(_month.year, _month.month + 1, 0);
    final weeks = ((_month.weekday - 1 + last.day) / 7).ceil(), end = DateTime(start.year, start.month, start.day + weeks * 7);
    final path = widget.filter.copy(sort: 'due', due: () => null).path(session.base, limit: 500, extra: {'dueFrom': start.toUtc().toIso8601String(), 'dueTo': end.toUtc().toIso8601String()});
    return Watch(path, builder: (context, data, item) {
      final days = <DateTime, List<CardData>>{};
      for (final card in (data['cards'] as List).cast<Json>().map(CardData.new)) {
        // A job that spans days shows on each of them.
        final due = dayOf(card.dueAt!), from = card.startAt == null ? due : dayOf(card.startAt!);
        for (var day = from.isBefore(start) ? start : from; !day.isAfter(due) && day.isBefore(end); day = DateTime(day.year, day.month, day.day + 1)) (days[day] ??= []).add(card);
      }
      final chosen = days[_day] ?? const <CardData>[];
      return RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(bottom: 96), children: [
        Halves(main: [
        Padding(padding: const EdgeInsets.fromLTRB(18, 0, 6, 0), child: Row(children: [
          Expanded(child: Text(monthYear(_month), style: context.type.titleLarge)),
          TextButton(onPressed: () => setState(() { final now = DateTime.now(); _month = DateTime(now.year, now.month); _day = dayOf(now); }), child: Text(t('today'))),
          IconButton(onPressed: () => _go(-1), tooltip: t('prevMonth'), icon: const Icon(LucideIcons.chevronLeft)), IconButton(onPressed: () => _go(1), tooltip: t('nextMonth'), icon: const Icon(LucideIcons.chevronRight)),
        ])),
        GestureDetector(
          onHorizontalDragEnd: (details) { final speed = details.primaryVelocity ?? 0; if (speed.abs() > 250) _go(speed > 0 ? -1 : 1); },
          child: Panel(child: Padding(padding: const EdgeInsets.all(6), child: Column(children: [
            ExcludeSemantics(child: Row(children: [for (final name in shortDays) Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text(name, textAlign: TextAlign.center, style: context.type.labelSmall!.copyWith(color: context.shades.muted))))])),
            for (var week = 0; week < weeks; week++) Row(children: [for (var i = 0; i < 7; i++) Expanded(child: _cell(DateTime(start.year, start.month, start.day + week * 7 + i), days))]),
          ]))),
        ),
        ], side: [
        Heading(longDay(_day), count: chosen.isEmpty ? null : chosen.length),
        if (chosen.isEmpty) Padding(padding: const EdgeInsets.symmetric(horizontal: 18), child: Text(t('nothingOnDay'), style: context.type.bodyMedium!.copyWith(color: context.shades.muted))) else Panel(child: Lines([for (final card in chosen) CardRow(card)])),
        ]),
      ]));
    });
  }

  Widget _cell(DateTime day, Map<DateTime, List<CardData>> days) {
    final cards = days[day] ?? const <CardData>[], here = day.month == _month.month, chosen = day == _day, today = sameDay(day, DateTime.now());
    return Semantics(button: true, selected: chosen, label: '${longDay(day)}${cards.isEmpty ? '' : ', ${countText(cards.length)}'}', excludeSemantics: true, child: InkWell(
      onTap: () => setState(() { _day = day; if (!here) _month = DateTime(day.year, day.month); }), borderRadius: BorderRadius.circular(8),
      child: SizedBox(height: 50, child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        Container(width: 30, height: 30, alignment: Alignment.center, decoration: BoxDecoration(shape: BoxShape.circle, color: chosen ? context.colors.primary : null, border: today && !chosen ? Border.all(color: context.colors.primary, width: 1.5) : null),
          child: Text('${day.day}', textScaler: TextScaler.noScaling, style: context.type.bodyMedium!.copyWith(height: 1, fontWeight: today || chosen ? FontWeight.w600 : FontWeight.w400, color: chosen ? context.colors.onPrimary : here ? null : context.shades.muted.withValues(alpha: .7)))),
        const SizedBox(height: 4),
        SizedBox(height: 6, child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [for (final card in cards.take(4)) Container(width: 6, height: 6, margin: const EdgeInsets.symmetric(horizontal: 1), decoration: BoxDecoration(color: ws.column(card.columnId)?.kind == 'normal' && isLate(card) ? context.colors.error : context.hue(ws.board(card.boardId)?.color).dot, borderRadius: BorderRadius.circular(2)))])),
      ])),
    ));
  }
}

class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key});
  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  String _query = '';
  Timer? _wait;
  @override
  void dispose() { _wait?.cancel(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final places = _query.isEmpty ? const <OrgData>[] : ws.organizations.where((item) => fold(item.name).contains(fold(_query))).take(5).toList();
    return Scaffold(
      appBar: AppBar(titleSpacing: 0, title: Padding(padding: const EdgeInsets.only(right: 16), child: TextField(
        autofocus: true, textInputAction: TextInputAction.search, decoration: InputDecoration(hintText: t('search')),
        onChanged: (value) { _wait?.cancel(); _wait = Timer(const Duration(milliseconds: 220), () { if (mounted) setState(() => _query = value.trim()); }); },
      ))),
      body: _query.isEmpty ? const SizedBox() : Reading(child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
        if (places.isNotEmpty) ...[Heading(t('organizations')), Panel(child: Lines([for (final item in places) OrganizationRow(item)]))],
        Watch(CardFilter(q: _query, status: 'all').path(session.base, limit: 50), builder: (context, data, _) {
          final cards = (data['cards'] as List).cast<Json>().map(CardData.new).toList();
          if (cards.isEmpty) return places.isEmpty ? Empty(t('noMatch')) : const SizedBox();
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Heading(t('cards'), count: data['total']), Panel(child: Lines([for (final card in cards) CardRow(card)]))]);
        }),
      ])),
    );
  }
}
