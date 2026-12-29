import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import 'common.dart';
import 'filter.dart';
import 'pickers.dart';

/// A visit in seconds: a title is enough, the rest is one tap each.
Future<void> createCard(BuildContext context, {String? organizationId, String? boardId}) async {
  if (ws.boards.isEmpty) return toast(t('emptyBoard'));
  await sheet<void>(context, title: t('addCard'), builder: (_) => _Create(organizationId: organizationId, boardId: boardId));
}

class _Create extends StatefulWidget {
  const _Create({this.organizationId, this.boardId});
  final String? organizationId, boardId;
  @override
  State<_Create> createState() => _CreateState();
}

class _CreateState extends State<_Create> {
  final _title = TextEditingController();
  late String _board = [widget.boardId, session.prefs['lastBoard']].whereType<String>().where((id) => ws.boards.any((board) => board.id == id)).firstOrNull ?? ws.boards.first.id;
  late String? _organization = widget.organizationId;
  late final _people = {session.userId};
  DateTime? _due;
  String? _contact;
  int? _remind;
  final _id = newId();
  bool _time = false, _busy = false;
  @override
  void dispose() { _title.dispose(); super.dispose(); }

  Future<void> _save({bool open = false}) async {
    if (_title.text.trim().isEmpty || _busy) return;
    setState(() => _busy = true);
    final made = await send('POST', '/cards', {'id': _id, 'title': _title.text.trim(), 'boardId': _board, 'assigneeIds': _people.toList(), if (_due != null) ...{'dueAt': _due!.toUtc().toIso8601String(), 'dueHasTime': _time, 'remindMinutes': _remind}, 'organizationId': ?_organization, 'contactId': ?_contact});
    if (!mounted) return;
    setState(() => _busy = false);
    if (made is! Map) return;
    if (session.prefs['lastBoard'] != _board) attempt(() async { await session.savePrefs({'lastBoard': _board}); return true; });
    Navigator.pop(context);
    if (open) { openCard(made['id']); } else { toast('“${_title.text.trim()}”', action: t('show'), run: () => openCard(made['id'])); }
  }

  @override
  Widget build(BuildContext context) {
    final today = DateTime.now();
    DateTime morning(int days) => DateTime(today.year, today.month, today.day + days, 9);
    bool on(int days) => _due != null && !_time && sameDay(_due!, morning(days));
    return Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextField(controller: _title, autofocus: true, maxLength: 300, minLines: 1, maxLines: 3, textCapitalization: TextCapitalization.sentences, textInputAction: TextInputAction.done, onSubmitted: (_) => _save(), decoration: InputDecoration(hintText: t('cardTitle'), counterText: '')),
      const SizedBox(height: 10),
      if (ws.boards.length > 1) _strip([for (final board in ws.boards) Pick(board.name, on: board.id == _board, hue: context.hue(board.color), onTap: () => setState(() => _board = board.id))]),
      _strip([
        Pick(t('today'), on: on(0), onTap: () => setState(() { _due = on(0) ? null : morning(0); _time = false; })), Pick(t('tomorrow'), on: on(1), onTap: () => setState(() { _due = on(1) ? null : morning(1); _time = false; })),
        Pick(_due != null && !on(0) && !on(1) ? dueText(_due!, _time) : t('date'), on: _due != null && !on(0) && !on(1), onTap: () async { final chosen = await chooseDue(context, _due, _time); if (chosen != null && mounted) setState(() { _due = chosen.$1; _time = chosen.$2; }); }),
      ]),
      _strip([for (final member in ws.members) Pick(member.id == session.userId ? t('me') : member.name, on: _people.contains(member.id), onTap: () => setState(() => _people.contains(member.id) ? _people.remove(member.id) : _people.add(member.id)))]),
      ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(LucideIcons.building2, size: 20), title: Text(ws.organization(_organization)?.name ?? t('chooseOrganization')), trailing: _organization == null ? const Icon(LucideIcons.chevronRight, size: 18) : IconButton(tooltip: t('remove'), icon: const Icon(LucideIcons.x, size: 18), onPressed: () => setState(() { _organization = null; _contact = null; })), onTap: () async { final id = await chooseOrganization(context); if (id != null && mounted) setState(() { _organization = id; _contact = null; }); }),
      if (_organization != null) ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(LucideIcons.contact, size: 20), title: Text(ws.contact(_contact)?.name ?? t('chooseContact')), trailing: _contact == null ? const Icon(LucideIcons.chevronRight, size: 18) : IconButton(tooltip: t('remove'), icon: const Icon(LucideIcons.x, size: 18), onPressed: () => setState(() => _contact = null)), onTap: () async { final id = await chooseContact(context, _organization!); if (id != null && mounted) setState(() => _contact = id); }),
      if (_due != null) ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(LucideIcons.alarmClock, size: 20), title: Text(t('reminder')), subtitle: Text(t(reminders[_remind]!)), trailing: const Icon(LucideIcons.chevronRight, size: 18), onTap: () async { final chosen = await chooseReminder(context, _remind, _time); if (chosen != null && mounted) setState(() => _remind = chosen.minutes); }),
      const SizedBox(height: 8),
      Row(children: [Expanded(child: OutlinedButton(onPressed: _busy ? null : () => _save(open: true), child: Text(t('addDetails')))), const SizedBox(width: 10), Expanded(child: FilledButton(onPressed: _busy ? null : _save, child: Text(t('add'))))]),
    ]));
  }
  Widget _strip(List<Widget> chips) => SingleChildScrollView(scrollDirection: Axis.horizontal, child: Row(children: [for (final chip in chips) Padding(padding: const EdgeInsets.only(right: 8), child: chip)]));
}
