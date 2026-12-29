import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/models.dart';
import '../core/push.dart';
import '../core/theme.dart';
import 'common.dart';
import 'home.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});
  Future<bool?> _prefs(Json changes) => attempt(() async { await session.savePrefs(changes); return true; });

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: session, builder: (context, _) {
    final prefs = session.prefs;
    Widget choice(String label, String key, Map<String, String> options) => Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(label), const SizedBox(height: 8), Segments(options: options, value: '${prefs[key] ?? 'system'}', onChanged: (value) => _prefs({key: value == 'system' ? null : value}))]));
    return Scaffold(
      appBar: AppBar(title: Text(t('settings'))),
      body: ListView(padding: const EdgeInsets.only(bottom: 32), children: [
        Heading(t('profile')),
        Panel(child: Lines([
          ListTile(leading: Avatar(id: session.userId, name: session.account.name, size: 38), title: Text(session.account.name), subtitle: Text(session.account.email), trailing: const Icon(LucideIcons.pencil, size: 18), onTap: () async {
            final name = await askText(context, title: t('yourName'), start: session.account.name);
            if (name != null && await attempt<Object>(() async => await session.api.call('PATCH', '/me', body: {'name': name})) != null) { session.account.name = name; await Future.wait([session.resource('/me').refresh(), session.resource(session.base).refresh()]); }
          }),
          ListTile(leading: const Icon(LucideIcons.server, size: 20), title: Text(t('server')), subtitle: Text(session.account.server.host)),
        ])),
        Heading(t('appearance')),
        Panel(child: Lines([choice(t('theme'), 'theme', {'system': t('system'), 'light': t('light'), 'dark': t('dark')}), choice(t('language'), 'locale', {'system': t('system'), 'tr': 'Türkçe', 'en': 'English'})])),
        Heading(t('notifySettings')),
        Panel(child: Lines([
          SwitchListTile(value: prefs['emailNotifications'] != false, onChanged: (on) => _prefs({'emailNotifications': on}), title: Text(t('emailMe')), subtitle: Text(t('emailMeHint'))),
          SwitchListTile(
            value: prefs['pushNotifications'] != false, title: Text(t('pushMe')), subtitle: Push.available && session.pushReady ? null : Text(t('pushOff')),
            onChanged: (on) async { if (on && Push.available && !await Push.ask()) toast(t('pushBlocked')); await _prefs({'pushNotifications': on}); },
          ),
        ])),
        Heading(ws.name),
        Panel(child: Lines([
          if (ws.canManage) ListTile(leading: const Icon(LucideIcons.pencil, size: 20), title: Text(t('workspaceName')), subtitle: Text(ws.name), onTap: () async { final name = await askText(context, title: t('workspaceName'), start: ws.name); if (name != null && await send('PATCH', '', {'name': name}) != null) await session.resource('/me').refresh(); }),
          if (ws.canManage) ListTile(leading: const Icon(LucideIcons.userPlus, size: 20), title: Text(t('inviteTeam')), subtitle: Text(t('inviteHint')), onTap: () => _invite(context)),
          for (final member in ws.members) ListTile(leading: Avatar(id: member.id, name: member.name, size: 34), title: Text(member.name), subtitle: Text('${t('roles.${member.role}')} · ${member.email}', maxLines: 1, overflow: TextOverflow.ellipsis)),
        ])),
        Heading(t('more')),
        Panel(child: Lines([
          ListTile(leading: const Icon(LucideIcons.externalLink, size: 20), title: Text(t('openWeb')), subtitle: Text(t('webSettings')), onTap: () => openUrl(session.account.server.resolve('/ui/w/${ws.id}/settings'))),
          ListTile(leading: const Icon(LucideIcons.logOut, size: 20), title: Text(t('signOut')), onTap: () async { if (await confirm(context, title: t('signOut'), text: t('signOutAsk'), action: t('signOut'), danger: false)) { navigator.currentState!.popUntil((route) => route.isFirst); await accounts.signOut(); } }),
        ])),
      ]),
    );
  });

  Future<void> _invite(BuildContext context) async {
    final email = await askText(context, title: t('inviteTeam'), hint: t('email'), action: t('sendInvite'), max: 200);
    if (email == null) return;
    final made = await send('POST', '/invites', {'email': email});
    if (made is! Map || !context.mounted) return;
    await sheet<void>(context, title: made['mailed'] == true ? t('inviteSent', email) : t('inviteTeam'), builder: (inner) => Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text(t(made['mailed'] == true ? 'inviteLinkAlso' : 'inviteLink')), const SizedBox(height: 8), SelectableText('${made['url']}', style: context.type.bodySmall), const SizedBox(height: 12),
      FilledButton.icon(onPressed: () async { await Clipboard.setData(ClipboardData(text: '${made['url']}')); if (inner.mounted) Navigator.pop(inner); toast(t('copied')); }, icon: const Icon(LucideIcons.copy, size: 18), label: Text(t('share'))),
    ])));
  }
}
