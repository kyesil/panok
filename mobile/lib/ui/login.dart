import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import 'common.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _email = TextEditingController(text: accounts.returning?.email), _password = TextEditingController();
  late final _host = TextEditingController(text: _show(accounts.returning?.server ?? Uri.parse(defaultServer)));
  late bool _asksHost = '${accounts.returning?.server ?? defaultServer}' != defaultServer;
  bool _busy = false, _hidden = true;
  String? _error, _hostError;

  static String _show(Uri uri) => uri.scheme == 'https' ? uri.authority : '$uri';
  @override
  void dispose() { _email.dispose(); _password.dispose(); _host.dispose(); super.dispose(); }

  Future<void> _enter() async {
    final server = _asksHost ? parseServer(_host.text) : Uri.parse(defaultServer);
    setState(() { _error = null; _hostError = server == null ? t('serverBad') : null; });
    if (server == null || _busy) return;
    if (_email.text.trim().isEmpty || _password.text.isEmpty) { setState(() => _error = t('errors.invalid')); return; }
    setState(() => _busy = true);
    try {
      if (_asksHost) {
        final door = Api(server);
        try {
          if ((await door.get('/health'))['app'] != 'panok') throw const ApiError('server_error', 0);
        } on ApiError catch (error) {
          setState(() => _hostError = t(error.code == 'offline' ? 'errors.offline' : 'serverNotPanok'));
          return;
        } finally {
          door.close();
        }
      }
      await accounts.signIn(server, _email.text, _password.text);
    } on ApiError catch (error) {
      if (mounted) setState(() => _error = errorText(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(canPop: accounts.session == null, onPopInvokedWithResult: (popped, _) { if (!popped) accounts.stopAdding(); }, child: Scaffold(
    body: SafeArea(child: Stack(children: [
      if (accounts.session != null) IconButton(onPressed: accounts.stopAdding, tooltip: t('back'), icon: const Icon(LucideIcons.arrowLeft)),
      Center(child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 400), child: AutofillGroup(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Align(alignment: Alignment.centerLeft, child: Semantics(
            label: 'Panok', image: true, onLongPressHint: t('server'),
            child: GestureDetector(
              onLongPress: () { Feedback.forLongPress(context); setState(() => _asksHost = true); },
              child: ClipRRect(borderRadius: BorderRadius.circular(18), child: Image.asset('assets/brand/icon.png', width: 76, height: 76, excludeFromSemantics: true)),
            ),
          )),
          const SizedBox(height: 24),
          Semantics(header: true, child: Text(t('signInTitle'), style: context.type.headlineMedium)),
          if (accounts.bringsWork) Padding(padding: const EdgeInsets.only(top: 8), child: Text(t('bringsWork'), style: context.type.bodyMedium!.copyWith(color: context.shades.muted))),
          const SizedBox(height: 24),
          AnimatedSize(duration: const Duration(milliseconds: 200), curve: Curves.easeOutCubic, alignment: Alignment.topCenter, child: !_asksHost ? const SizedBox(width: double.infinity) : Padding(
            padding: const EdgeInsets.only(bottom: 14, top: 6),
            child: TextField(
              controller: _host, keyboardType: TextInputType.url, autocorrect: false, textInputAction: TextInputAction.next,
              decoration: InputDecoration(labelText: t('server'), helperText: t('serverHint'), errorText: _hostError, prefixIcon: const Icon(LucideIcons.server, size: 19),
                // "Next" on the keyboard goes to the next field, not to this button.
                suffixIcon: ExcludeFocusTraversal(child: IconButton(tooltip: t('serverDefault'), icon: const Icon(LucideIcons.x, size: 19), onPressed: () => setState(() { _asksHost = false; _hostError = null; _host.text = _show(Uri.parse(defaultServer)); })))),
            ),
          )),
          TextField(controller: _email, keyboardType: TextInputType.emailAddress, autocorrect: false, autofillHints: const [AutofillHints.username], textInputAction: TextInputAction.next, decoration: InputDecoration(labelText: t('email'))),
          const SizedBox(height: 14),
          TextField(
            controller: _password, obscureText: _hidden, autofillHints: const [AutofillHints.password], textInputAction: TextInputAction.done, onSubmitted: (_) => _enter(),
            decoration: InputDecoration(labelText: t('password'), suffixIcon: IconButton(tooltip: t(_hidden ? 'show' : 'hide'), icon: Icon(_hidden ? LucideIcons.eye : LucideIcons.eyeOff, size: 19), onPressed: () => setState(() => _hidden = !_hidden))),
          ),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Semantics(liveRegion: true, child: Text(_error!, style: context.type.bodyMedium!.copyWith(color: context.colors.error)))),
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy ? null : _enter, child: _busy ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2)) : Text(t('signIn'))),
          const SizedBox(height: 6),
          TextButton(onPressed: () { final server = _asksHost ? parseServer(_host.text) : Uri.parse(defaultServer); if (server != null) openUrl(server.resolve('/forgot?lang=$language')); }, child: Text(t('forgot'))),
          if (accounts.phone == null) ...[
            const SizedBox(height: 10),
            OutlinedButton(onPressed: _busy ? null : () => attempt(() async { await accounts.stayOnPhone(); return true; }), child: Text(t('withoutAccount'))),
            Padding(padding: const EdgeInsets.only(top: 8, bottom: 8), child: Text(t('withoutAccountHint'), textAlign: TextAlign.center, style: context.type.bodySmall)),
          ],
          Padding(padding: const EdgeInsets.only(top: 8), child: Text(t('inviteOnly'), textAlign: TextAlign.center, style: context.type.bodySmall)),
          for (final account in accounts.list.where((item) => item.token != null && item != accounts.session?.account)) ListTile(leading: Avatar(id: account.userId, name: account.name), title: Text(account.name), subtitle: Text(placeOf(account)), onTap: () => accounts.use(account)),
        ]))),
      )),
    ])),
  ));
}
