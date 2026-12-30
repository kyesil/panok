import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/models.dart';
import '../core/push.dart';
import '../core/theme.dart';
import 'common.dart';

/// What someone wants to hear about, and how. The defaults mirror web/src/lib/notify.ts.
class NotifySettings extends StatelessWidget {
  const NotifySettings({super.key});
  static const _kinds = ['assigned', 'mentioned', 'commented', 'moved', 'updated', 'reminder'], _mailed = {'assigned', 'mentioned', 'reminder'};
  static const _masters = {'push': 'pushNotifications', 'email': 'emailNotifications'};
  Future<void> _set(Json changes) => attempt(() async { await session.savePrefs(changes); return true; });

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: session, builder: (context, _) {
    final prefs = session.prefs, channels = {'app': t('channelApp'), 'push': t('channelPush'), if (session.mailReady) 'email': t('email')};
    bool open(String channel) => !_masters.containsKey(channel) || prefs[_masters[channel]] != false;
    bool chosen(String kind, String channel) => switch (prefs['notify.$kind.$channel']) { final bool own => own, _ => channel != 'email' || _mailed.contains(kind) };
    final muted = context.type.bodySmall!.copyWith(color: context.shades.muted);
    return Reading(child: ListView(padding: const EdgeInsets.only(top: 7, bottom: 16), children: [
      Panel(child: Lines([
        SwitchListTile(
          value: open('push'), title: Text(t('pushMe')), subtitle: Push.available && session.pushReady ? null : Text(t('pushOff')),
          onChanged: (on) async { if (on && Push.available && !await Push.ask()) toast(t('pushBlocked')); await _set({'pushNotifications': on}); },
        ),
        if (session.mailReady) SwitchListTile(value: open('email'), title: Text(t('emailMe')), onChanged: (on) => _set({'emailNotifications': on})),
      ])),
      const SizedBox(height: 9),
      Panel(child: Padding(padding: const EdgeInsets.fromLTRB(8, 7, 4, 4), child: Table(
        columnWidths: {0: const FlexColumnWidth(), for (var at = 1; at <= channels.length; at++) at: const FixedColumnWidth(62)}, defaultVerticalAlignment: TableCellVerticalAlignment.middle,
        children: [
          TableRow(children: [Text(t('notifyWhen'), style: muted), for (final name in channels.values) Text(name, textAlign: TextAlign.center, maxLines: 1, overflow: TextOverflow.ellipsis, style: muted)]),
          for (final kind in _kinds) TableRow(decoration: BoxDecoration(border: Border(top: BorderSide(color: context.shades.line))), children: [
            Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text(t('notifyKinds.$kind'))),
            for (final MapEntry(key: channel, value: name) in channels.entries) Checkbox(
              semanticLabel: '${t('notifyKinds.$kind')}: $name', value: open(channel) && chosen(kind, channel),
              onChanged: open(channel) ? (on) => _set({'notify.$kind.$channel': on}) : null,
            ),
          ]),
        ],
      ))),
    ]));
  });
}
