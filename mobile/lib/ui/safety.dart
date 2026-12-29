import 'dart:async';

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import 'common.dart';

typedef Someone = ({String id, String name});

/// People whose comments this person has asked not to see.
List<Someone> blockedOf(Session session) => [for (final item in ((session.me?['blocked'] as List?) ?? const []).cast<Map>()) (id: '${item['id']}', name: '${item['name']}')];
bool isBlocked(String id) => blockedOf(session).any((item) => item.id == id);

/// Hides or shows someone's comments again. Any screen may carry their words, so all of them are read anew.
Future<bool> setBlocked(String id, bool on) async {
  final here = session;
  if (await attempt<Object>(() async => await here.api.call(on ? 'PUT' : 'DELETE', '/me/blocks/$id') as Object? ?? true) == null) return false;
  await here.resource('/me').refresh();
  unawaited(here.invalidate((path) => path != '/me'));
  return true;
}

Future<void> askBlock(BuildContext context, Someone person) async {
  if (await confirm(context, title: '${t('block')}: ${person.name}', text: t('blockAsk', person.name), action: t('block'))) await setBlocked(person.id, true);
}

/// The two things one can do about somebody, for the menu of a comment, a file or a member.
List<Widget> safetyActions(BuildContext context, BuildContext menu, {required String kind, required String targetId, Someone? person}) => [
  ListTile(leading: const Icon(LucideIcons.flag, size: 20), title: Text(t('report')), onTap: () { Navigator.pop(menu); unawaited(sheet<void>(context, title: kind == 'person' && person != null ? '${t('reportTitle')}: ${person.name}' : t('reportTitle'), builder: (_) => _Report(kind: kind, targetId: targetId, person: person))); }),
  if (person != null) ListTile(leading: const Icon(LucideIcons.ban, size: 20), title: Text(isBlocked(person.id) ? t('unblock') : '${t('block')}: ${person.name}'), onTap: () { Navigator.pop(menu); unawaited(isBlocked(person.id) ? setBlocked(person.id, false) : askBlock(context, person)); }),
];

class _Report extends StatefulWidget {
  const _Report({required this.kind, required this.targetId, this.person});
  final String kind, targetId;
  final Someone? person;
  @override
  State<_Report> createState() => _ReportState();
}

class _ReportState extends State<_Report> {
  final _note = TextEditingController();
  String? _reason;
  bool _also = false, _busy = false;
  @override
  void dispose() { _note.dispose(); super.dispose(); }

  Future<void> _send() async {
    setState(() => _busy = true);
    final note = _note.text.trim(), person = widget.person;
    if (await send('POST', '/reports', {'kind': widget.kind, 'targetId': widget.targetId, 'reason': _reason, 'note': note.isEmpty ? null : note}) == null) { if (mounted) setState(() => _busy = false); return; }
    if (_also && person != null) await setBlocked(person.id, true);
    if (mounted) Navigator.pop(context);
    toast(t('reported'));
  }

  @override
  Widget build(BuildContext context) {
    final person = widget.person;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 6), child: Text(t('reportHint'), style: context.type.bodyMedium!.copyWith(color: context.shades.muted))),
      RadioGroup<String>(groupValue: _reason, onChanged: (value) => setState(() => _reason = value), child: Column(children: [
        for (final (key, name) in [('rude', t('reasons.rude')), ('private', t('reasons.private')), ('unrelated', t('reasons.unrelated')), ('other', t('reasons.other'))]) RadioListTile<String>(value: key, title: Text(name)),
      ])),
      Padding(padding: const EdgeInsets.fromLTRB(16, 6, 16, 6), child: TextField(controller: _note, maxLength: 1000, minLines: 1, maxLines: 4, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(labelText: '${t('reportNote')} (${t('optional')})', counterText: ''))),
      if (person != null && !isBlocked(person.id)) CheckboxListTile(value: _also, onChanged: (on) => setState(() => _also = on == true), controlAffinity: ListTileControlAffinity.leading, title: Text(t('blockAlso', person.name)), subtitle: _also ? Text(t('blockAsk', person.name)) : null),
      Padding(padding: const EdgeInsets.fromLTRB(16, 10, 16, 16), child: FilledButton(onPressed: _reason == null || _busy ? null : _send, child: Text(t('reportSend')))),
    ]);
  }
}
