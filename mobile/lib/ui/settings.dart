import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/push.dart';
import '../core/theme.dart';
import 'common.dart';
import 'home.dart';
import 'profile.dart';
import 'safety.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});
  Future<bool?> _prefs(Json changes) => attempt(() async { await session.savePrefs(changes); return true; });

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: session, builder: (context, _) {
    final prefs = session.prefs;
    Widget choice(String label, String key, Map<String, String> options) => Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(label), const SizedBox(height: 8), Segments(options: options, value: '${prefs[key] ?? 'system'}', onChanged: (value) => _prefs({key: value == 'system' ? null : value}))]));
    return Scaffold(
      appBar: AppBar(title: Text(t('settings'))),
      body: Reading(child: ListView(padding: const EdgeInsets.only(bottom: 32), children: [
        Heading(t('profile')),
        Panel(child: Lines([
          ListTile(leading: Avatar(id: session.userId, name: session.account.name, size: 38), title: Text(session.account.name), subtitle: Text(onPhone ? t('onThisPhone') : session.account.email), trailing: const Icon(LucideIcons.pencil, size: 18), onTap: () async {
            final name = await askText(context, title: t('yourName'), start: session.account.name);
            if (name != null && await attempt<Object>(() async => await session.api.call('PATCH', '/me', body: {'name': name})) != null) { session.account.name = name; await Future.wait([session.resource('/me').refresh(), session.resource(session.base).refresh()]); }
          }),
          if (onPhone) ListTile(leading: const Icon(LucideIcons.cloudUpload, size: 20), title: Text(t('signInAndSync')), subtitle: Text(t('signInAndSyncHint')), onTap: () { navigator.currentState!.popUntil((route) => route.isFirst); accounts.startAdding(); })
          else ListTile(leading: const Icon(LucideIcons.monitorSmartphone, size: 20), title: Text(t('devices')), subtitle: Text(t('phoneSession')), onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const ProfileScreen(start: ProfileScreen.devices)))),
          if (!onPhone) ListTile(leading: const Icon(LucideIcons.server, size: 20), title: Text(t('server')), subtitle: Text(session.account.server.host)),
        ])),
        Heading(t('appearance')),
        Panel(child: Lines([choice(t('theme'), 'theme', {'system': t('system'), 'light': t('light'), 'dark': t('dark')}), choice(t('language'), 'locale', {'system': t('system'), 'tr': 'Türkçe', 'en': 'English'})])),
        Heading(t('notifySettings')),
        if (onPhone) Padding(padding: const EdgeInsets.symmetric(horizontal: 18), child: Text(t('remindersHere'), style: context.type.bodyMedium!.copyWith(color: context.shades.muted)))
        else Panel(child: Lines([
          SwitchListTile(value: prefs['emailNotifications'] != false, onChanged: (on) => _prefs({'emailNotifications': on}), title: Text(t('emailMe')), subtitle: Text(t('emailMeHint'))),
          SwitchListTile(
            value: prefs['pushNotifications'] != false, title: Text(t('pushMe')), subtitle: Push.available && session.pushReady ? null : Text(t('pushOff')),
            onChanged: (on) async { if (on && Push.available && !await Push.ask()) toast(t('pushBlocked')); await _prefs({'pushNotifications': on}); },
          ),
        ])),
        Heading(ws.name),
        Panel(child: Lines([
          if (ws.canManage) ListTile(leading: const Icon(LucideIcons.pencil, size: 20), title: Text(t('workspaceName')), subtitle: Text(ws.name), onTap: () async { final name = await askText(context, title: t('workspaceName'), start: ws.name); if (name != null && await send('PATCH', '', {'name': name}) != null) await session.resource('/me').refresh(); }),
          if (ws.canManage && !onPhone) ListTile(leading: const Icon(LucideIcons.userPlus, size: 20), title: Text(t('inviteTeam')), subtitle: Text(t('inviteHint')), onTap: () => _invite(context)),
          if (!onPhone) for (final member in ws.members) ListTile(leading: Avatar(id: member.id, name: member.name, size: 34), title: Text(member.name), subtitle: Text('${t('roles.${member.role}')} · ${isBlocked(member.id) ? t('blockedTag') : member.email}', maxLines: 1, overflow: TextOverflow.ellipsis),
            contentPadding: const EdgeInsets.only(left: 16, right: 2),
            trailing: member.id == session.userId ? null : IconButton(tooltip: '${t('more')}: ${member.name}', icon: Icon(LucideIcons.ellipsis, size: 18, color: context.shades.muted), onPressed: () => sheet<void>(context, title: member.name, builder: (inner) => Column(children: safetyActions(context, inner, kind: 'person', targetId: member.id, person: (id: member.id, name: member.name)))))),
        ])),
        if (blockedOf(session).isNotEmpty) ...[
          Heading(t('blockedPeople')),
          Panel(child: Lines([for (final person in blockedOf(session)) ListTile(leading: Avatar(id: person.id, name: person.name, size: 34), title: Text(person.name), trailing: TextButton(onPressed: () => setBlocked(person.id, false), child: Text(t('unblock'))))])),
        ],
        Heading(t('more')),
        Panel(child: Lines([
          if (!onPhone) ListTile(leading: const Icon(LucideIcons.externalLink, size: 20), title: Text(t('openWeb')), subtitle: Text(t('webSettings')), onTap: () => openUrl(session.account.server.resolve('/ui/w/${ws.id}/settings'))),
          ListTile(leading: const Icon(LucideIcons.shieldCheck, size: 20), title: Text(t('privacy')), onTap: () => openUrl((onPhone ? Uri.parse(defaultServer) : session.account.server).resolve('/privacy?lang=$language'))),
          if (!onPhone) ListTile(leading: const Icon(LucideIcons.logOut, size: 20), title: Text(t('signOut')), onTap: () async { if (await askSignOut(context)) { navigator.currentState!.popUntil((route) => route.isFirst); await accounts.signOut(); } }),
          if (!onPhone) ListTile(leading: Icon(LucideIcons.trash2, size: 20, color: context.colors.error), title: Text(t('deleteAccount')), onTap: () => _delete(context)),
        ])),
      ])),
    );
  });

  Future<void> _delete(BuildContext context) async {
    final box = TextEditingController();
    final password = await showDialog<String>(context: context, builder: (context) => AlertDialog(
      title: Text(t('deleteAccount')),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [Text(t('deleteAccountAsk')), const SizedBox(height: 14), TextField(controller: box, obscureText: true, autofillHints: const [AutofillHints.password], decoration: InputDecoration(labelText: t('password')))]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: Text(t('cancel'))),
        FilledButton(style: FilledButton.styleFrom(backgroundColor: context.colors.error, foregroundColor: context.colors.onError), onPressed: () => Navigator.pop(context, box.text), child: Text(t('deleteAccount'))),
      ],
    ));
    if (password == null || password.isEmpty) return;
    if (await attempt(() async { await accounts.signOut(delete: password); return true; }) == null) return;
    navigator.currentState!.popUntil((route) => route.isFirst);
    toast(t('accountDeleted'));
  }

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
