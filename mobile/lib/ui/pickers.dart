import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/theme.dart';
import 'common.dart';
import 'filter.dart';

/// A day, and a time only when it matters. Without one the day itself is stored as 09:00.
Future<(DateTime, bool)?> chooseDue(BuildContext context, DateTime? start, bool hasTime) async {
  final now = DateTime.now();
  final day = await showDatePicker(context: context, initialDate: start ?? now, firstDate: DateTime(now.year - 2), lastDate: DateTime(now.year + 10));
  if (day == null || !context.mounted) return null;
  final time = await showTimePicker(context: context, initialTime: hasTime && start != null ? TimeOfDay.fromDateTime(start) : const TimeOfDay(hour: 9, minute: 0), helpText: t('time'), cancelText: t('none'), builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(alwaysUse24HourFormat: true), child: child!));
  return (DateTime(day.year, day.month, day.day, time?.hour ?? 9, time?.minute ?? 0), time != null);
}

Future<String?> chooseOrganization(BuildContext context) => sheet<String>(context, title: t('chooseOrganization'), tall: true, builder: (_) => FindList(
  items: [for (final item in ws.organizations) (id: item.id, name: item.name, under: t('orgKind.${item.kind}'))],
  onCreate: (name) async { final made = await send('POST', '/organizations', {'name': name, 'kind': fold(name).contains('belediye') ? 'municipality' : 'company'}); if (made is Map) await session.resource(session.base).refresh(); return made is Map ? made['id'] as String : null; },
));

/// With an institution its people, without one everybody. A person needs no institution.
Future<String?> chooseContact(BuildContext context, String? organizationId) => sheet<String>(context, title: t('chooseContact'), tall: organizationId == null, builder: (_) => FindList(
  items: [for (final item in ws.contacts) if (organizationId == null || item.organizationId == organizationId) (id: item.id, name: item.name, under: organizationId == null ? [?ws.organization(item.organizationId)?.name, ?item.title].join(' · ') : item.title)],
  onCreate: (name) async { final made = await send('POST', organizationId == null ? '/contacts' : '/organizations/$organizationId/contacts', {'name': name}); if (made is Map) await session.resource(session.base).refresh(); return made is Map ? made['id'] as String : null; },
));

/// Search, choose, or make a new one from what was typed.
class FindList extends StatefulWidget {
  const FindList({super.key, required this.items, required this.onCreate});
  final List<({String id, String name, String? under})> items;
  final Future<String?> Function(String name) onCreate;
  @override
  State<FindList> createState() => _FindListState();
}
class _FindListState extends State<FindList> {
  String _word = '';
  @override
  Widget build(BuildContext context) {
    final word = fold(_word.trim()), found = widget.items.where((item) => fold(item.name).contains(word)).take(60).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(padding: const EdgeInsets.fromLTRB(8, 0, 8, 4), child: TextField(autofocus: widget.items.length > 6 || widget.items.isEmpty, maxLength: 120, textCapitalization: TextCapitalization.words, onChanged: (value) => setState(() => _word = value), decoration: InputDecoration(hintText: t('find'), counterText: '', prefixIcon: const Icon(LucideIcons.search, size: 19)))),
      for (final item in found) ListTile(title: Text(item.name), subtitle: item.under == null || item.under!.isEmpty ? null : Text(item.under!), onTap: () => Navigator.pop(context, item.id)),
      if (_word.trim().isNotEmpty && !found.any((item) => fold(item.name) == word)) ListTile(leading: const Icon(LucideIcons.plus, size: 20), title: Text(t('createNamed', _word.trim())), onTap: () async { final id = await widget.onCreate(_word.trim()); if (id != null && context.mounted) Navigator.pop(context, id); }),
    ]);
  }
}

Future<Set<String>?> choosePeople(BuildContext context, List<String> start) {
  final chosen = {...start};
  return sheet<Set<String>>(context, title: t('assign'), builder: (_) => StatefulBuilder(builder: (context, setState) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final member in ws.members) CheckboxListTile(value: chosen.contains(member.id), onChanged: (_) => setState(() => chosen.contains(member.id) ? chosen.remove(member.id) : chosen.add(member.id)), secondary: Avatar(id: member.id, name: member.name, size: 32), title: Text(member.id == session.userId ? '${member.name} (${t('you')})' : member.name)),
    Padding(padding: const EdgeInsets.all(8), child: FilledButton(onPressed: () => Navigator.pop(context, chosen), child: Text(t('done')))),
  ])));
}

Future<Set<String>?> chooseLabels(BuildContext context, List<String> start) {
  final chosen = {...start};
  return sheet<Set<String>>(context, title: t('labels'), builder: (_) => StatefulBuilder(builder: (context, setState) => Padding(padding: const EdgeInsets.fromLTRB(8, 0, 8, 8), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Wrap(spacing: 4, children: [for (final label in ws.labels) Pick(label.name, on: chosen.contains(label.id), hue: context.hue(label.color), onTap: () => setState(() => chosen.contains(label.id) ? chosen.remove(label.id) : chosen.add(label.id)))]),
    Align(alignment: Alignment.centerLeft, child: TextButton.icon(icon: const Icon(LucideIcons.plus, size: 18), label: Text(t('newLabel')), onPressed: () async {
      final name = await askText(context, title: t('newLabel'), max: 60, action: t('create'));
      if (name == null) return;
      final colors = hues.keys.toList();
      final made = await send('POST', '/labels', {'name': name, 'color': colors[ws.labels.length % colors.length]});
      if (made is Map) { await session.resource(session.base).refresh(); chosen.add(made['id']); if (context.mounted) setState(() {}); }
    })),
    const SizedBox(height: 3),
    FilledButton(onPressed: () => Navigator.pop(context, chosen), child: Text(t('done'))),
  ]))));
}

const reminders = <int?, String>{null: 'remNone', 0: 'remAt', 15: 'rem15', 60: 'rem60', 180: 'rem180', 1440: 'rem1440', 2880: 'rem2880'};
/// The answer is wrapped, because "no reminder" is an answer too.
Future<({int? minutes})?> chooseReminder(BuildContext context, int? now, bool hasTime) => sheet<({int? minutes})>(context, title: t('reminder'), builder: (context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
  if (!hasTime) Padding(padding: const EdgeInsets.fromLTRB(8, 0, 8, 3), child: Text(t('remDateOnly'), style: context.type.bodySmall)),
  for (final MapEntry(key: minutes, value: name) in reminders.entries) ListTile(title: Text(t(name)), trailing: now == minutes ? const Icon(LucideIcons.check, size: 18) : null, onTap: () => Navigator.pop(context, (minutes: minutes))),
]));
