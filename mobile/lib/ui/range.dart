import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/theme.dart';

/// The ranges people ask for most, by name. Whole days, the last one included; weeks begin on Monday.
List<(String, DateTimeRange)> quickRanges() {
  final now = DateTime.now(), y = now.year, m = now.month, d = now.day, monday = d + 1 - now.weekday;
  DateTimeRange span(DateTime start, [DateTime? end]) => DateTimeRange(start: start, end: end ?? DateTime(y, m, d));
  return [
    ('today', span(DateTime(y, m, d))), ('yesterday', span(DateTime(y, m, d - 1), DateTime(y, m, d - 1))),
    ('thisWeek', span(DateTime(y, m, monday))), ('lastWeek', span(DateTime(y, m, monday - 7), DateTime(y, m, monday - 1))), ('lastDays', span(DateTime(y, m, d - 6))),
    ('thisMonth', span(DateTime(y, m))), ('lastMonth', span(DateTime(y, m - 1), DateTime(y, m, 0))), ('last30Days', span(DateTime(y, m, d - 29))),
  ];
}
/// On a Monday "today" and "this week" are the same day: the first name counts.
String? quickName(DateTimeRange? range) => quickRanges().where((one) => one.$2 == range).firstOrNull?.$1;

/// A month to choose days from, with the usual ranges above it. The first touch is a day of its own, a second one makes it a range.
class RangePicker extends StatefulWidget {
  const RangePicker({super.key, required this.value, required this.onChange, required this.onDone});
  final DateTimeRange? value;
  final ValueChanged<DateTimeRange> onChange;
  final VoidCallback onDone;
  @override
  State<RangePicker> createState() => _RangePickerState();
}

class _RangePickerState extends State<RangePicker> {
  late DateTimeRange? _value = widget.value;
  late DateTime _month = DateTime((_value?.end ?? DateTime.now()).year, (_value?.end ?? DateTime.now()).month);
  /// The first of two days has been touched.
  bool _open = false;

  void _take(DateTimeRange range, {required bool done}) {
    setState(() { _value = range; _open = !done; });
    widget.onChange(range);
    if (done) widget.onDone();
  }
  void _touch(DateTime day) {
    final start = _value?.start;
    if (!_open || start == null) return _take(DateTimeRange(start: day, end: day), done: false);
    _take(day.isBefore(start) ? DateTimeRange(start: day, end: start) : DateTimeRange(start: start, end: day), done: true);
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now(), chosen = quickName(_value), last = _month.year == now.year && _month.month == now.month;
    void go(int step) => setState(() => _month = DateTime(_month.year, _month.month + step));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SingleChildScrollView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(12, 0, 8, 0), child: Row(children: [
        for (final (name, range) in quickRanges()) Padding(padding: const EdgeInsets.only(right: 4), child: ChoiceChip(
          label: Text(t(name)), selected: name == chosen, showCheckmark: false, onSelected: (_) => _take(range, done: true),
          backgroundColor: context.colors.surface, selectedColor: context.hue('sage').ground, side: BorderSide(color: name == chosen ? context.colors.primary : context.shades.line), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          labelStyle: context.type.bodyMedium!.copyWith(color: name == chosen ? context.hue('sage').ink : null, fontWeight: name == chosen ? FontWeight.w600 : FontWeight.w400),
        )),
      ])),
      Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 440), child: Padding(padding: const EdgeInsets.fromLTRB(12, 4, 12, 8), child: Column(children: [
        Row(children: [
          Expanded(child: Padding(padding: const EdgeInsets.only(left: 6), child: Semantics(liveRegion: true, child: Text(monthYear(_month), style: context.type.titleMedium)))),
          IconButton(tooltip: t('prevMonth'), icon: const Icon(LucideIcons.chevronLeft, size: 21), onPressed: () => go(-1)),
          IconButton(tooltip: t('nextMonth'), icon: const Icon(LucideIcons.chevronRight, size: 21), onPressed: last ? null : () => go(1)),
        ]),
        ExcludeSemantics(child: Row(children: [for (final name in shortDays) Expanded(child: Center(child: Text(name, style: context.type.labelMedium!.copyWith(color: context.shades.muted))))])),
        const SizedBox(height: 4),
        // Always six weeks, so that the arrows stay under the finger.
        for (var week = 0; week < 6; week++) Row(children: [for (var i = 0; i < 7; i++) Expanded(child: _day(context, week * 7 + i + 2 - _month.weekday))]),
      ])))),
    ]);
  }

  Widget _day(BuildContext context, int number) {
    final day = DateTime(_month.year, _month.month, number), away = dayDistance(day), range = _value;
    if (day.month != _month.month) return const SizedBox(height: 42);
    final inside = range != null && !day.isBefore(range.start) && !day.isAfter(range.end), first = inside && day == range.start, end = inside && day == range.end, edge = first || end;
    const round = Radius.circular(10);
    return Semantics(button: true, enabled: away <= 0, selected: inside, label: longDay(day), excludeSemantics: true, onTap: away > 0 ? null : () => _touch(day), child: Container(
      height: 38, margin: const EdgeInsets.symmetric(vertical: 2),
      decoration: BoxDecoration(color: inside ? context.hue('sage').ground : null, borderRadius: BorderRadius.horizontal(left: first ? round : Radius.zero, right: end ? round : Radius.zero)),
      child: Material(color: edge ? context.colors.primary : Colors.transparent, borderRadius: const BorderRadius.all(round), child: InkWell(
        borderRadius: const BorderRadius.all(round), onTap: away > 0 ? null : () => _touch(day),
        child: Container(
          alignment: Alignment.center, decoration: away == 0 && !edge ? BoxDecoration(borderRadius: const BorderRadius.all(round), border: Border.all(color: context.colors.primary)) : null,
          child: Text('$number', style: context.type.bodyMedium!.copyWith(color: edge ? context.colors.onPrimary : away > 0 ? context.shades.muted.withValues(alpha: .5) : inside ? context.hue('sage').ink : null, fontWeight: edge || away == 0 ? FontWeight.w600 : FontWeight.w400)),
        ),
      )),
    ));
  }
}
