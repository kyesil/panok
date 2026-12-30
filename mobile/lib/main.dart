import 'dart:async';

import 'package:app_links/app_links.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'core/dates.dart';
import 'core/device.dart';
import 'core/i18n.dart';
import 'core/push.dart';
import 'core/session.dart';
import 'core/theme.dart';
import 'ui/common.dart';
import 'ui/inbox.dart';
import 'ui/login.dart';
import 'ui/shell.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  LicenseRegistry.addLicense(() async* { yield LicenseEntryWithLineBreaks(['Mona Sans'], await rootBundle.loadString('assets/fonts/OFL.txt')); });
  runApp(const PanokApp());
}

class PanokApp extends StatefulWidget {
  const PanokApp({super.key});
  @override
  State<PanokApp> createState() => _PanokAppState();
}

class _PanokAppState extends State<PanokApp> with WidgetsBindingObserver {
  Session? _session;
  /// A card someone asked for before the app was ready to show it.
  ({String? server, String? user, String workspace, String? card, Map<String, String>? summary})? _wanted;
  StreamSubscription<Uri>? _links;
  final _pages = ToastObserver();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _speak();
    accounts
      ..addListener(_accountsChanged)
      ..onMoved = (problem) => toast(problem == null ? t('arrived') : t('cannotMove', errorText(problem)));
    unawaited(_begin());
  }
  Future<void> _begin() async {
    await introduceDevice();
    await accounts.load();
    _links = AppLinks().uriLinkStream.listen(_link);
    await Push.start((data) => _want((server: data['server'], user: data['userId'], workspace: '${data['workspaceId']}', card: data['cardId'], summary: data['summary'] == null ? null : Uri.splitQueryString('${data['summary']}'))));
    if (accounts.session case final session?) unawaited(Push.register(session));
  }
  @override
  void dispose() { _links?.cancel(); WidgetsBinding.instance.removeObserver(this); accounts.removeListener(_accountsChanged); super.dispose(); }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) accounts.session?.resume();
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) accounts.session?.pause();
  }
  @override
  void didChangeLocales(List<Locale>? locales) => setState(_speak);
  @override
  void didChangePlatformBrightness() => setState(() {});

  void _speak() {
    final chosen = accounts.session?.prefs['locale'];
    language = chosen == 'tr' || chosen == 'en' ? '$chosen' : WidgetsBinding.instance.platformDispatcher.locale.languageCode == 'tr' ? 'tr' : 'en';
    accounts.session?.api.locale = language;
  }

  void _accountsChanged() {
    final now = accounts.session;
    if (_session != now) {
      _session?.removeListener(_sessionChanged);
      _session = now?..addListener(_sessionChanged);
      now?.onNotice = (note) => toast('${describeNotice(note.type, note.data)}: ${note.cardTitle ?? note.workspaceName}', action: t('show'), run: () => openNotice(workspaceId: note.workspaceId, cardId: note.cardId, summary: note.summary));
      now?.api.onLost = (why) => toast(t('lostChange', errorText(why)));
      navigator.currentState?.popUntil((route) => route.isFirst);
      tab.value = 0;
    }
    _sessionChanged();
  }
  void _sessionChanged() {
    if (!mounted) return;
    setState(_speak);
    _open();
    // Whether the server can send notifications is known only once the profile has arrived.
    if (accounts.session case final session?) unawaited(Push.register(session));
  }

  /* ---- arriving from a link or a notification --------------------------------- */
  void _link(Uri uri) {
    final match = RegExp(r'^/ui/w/([0-9a-f-]{36})/c/([0-9a-f-]{36})$').firstMatch(uri.path);
    final summary = RegExp(r'^/ui/w/([0-9a-f-]{36})/profile/summaries$').firstMatch(uri.path);
    if (summary != null) _want((server: uri.origin, user: null, workspace: summary[1]!, card: null, summary: uri.queryParameters));
    if (match != null) _want((server: uri.origin, user: null, workspace: match[1]!, card: match[2]!, summary: null));
  }
  void _want(({String? server, String? user, String workspace, String? card, Map<String, String>? summary}) target) { _wanted = target; _open(); }

  void _open() {
    final target = _wanted, now = accounts.session;
    if (target == null || !accounts.ready || now == null) return;
    bool fits(Account account) => account.token != null && (target.server == null || account.server.origin == Uri.parse(target.server!).origin) && (target.user == null || account.userId == target.user);
    if (!fits(now.account)) {
      final other = accounts.list.where(fits).firstOrNull;
      if (other == null) { _wanted = null; return; }
      unawaited(accounts.use(other, workspace: target.workspace));
      return;
    }
    if (now.workspace == null) return;
    _wanted = null;
    WidgetsBinding.instance.addPostFrameCallback((_) { if (accounts.session == now) unawaited(openNotice(workspaceId: target.workspace, cardId: target.card, summary: target.summary)); });
  }

  @override
  Widget build(BuildContext context) {
    final theme = accounts.session?.prefs['theme'];
    return MaterialApp(
      title: 'Panok', debugShowCheckedModeBanner: false, navigatorKey: navigator, navigatorObservers: [_pages],
      theme: buildTheme(Brightness.light), darkTheme: buildTheme(Brightness.dark), themeMode: theme == 'light' ? ThemeMode.light : theme == 'dark' ? ThemeMode.dark : ThemeMode.system,
      locale: Locale(language), supportedLocales: const [Locale('tr'), Locale('en')], localizationsDelegates: GlobalMaterialLocalizations.delegates,
      builder: (context, child) => AnnotatedRegion<SystemUiOverlayStyle>(
        value: SystemUiOverlayStyle(statusBarColor: Colors.transparent, statusBarIconBrightness: context.shades.dark ? Brightness.light : Brightness.dark, statusBarBrightness: Theme.of(context).brightness, systemNavigationBarColor: context.colors.surface, systemNavigationBarIconBrightness: context.shades.dark ? Brightness.light : Brightness.dark),
        child: ToastHost(child: child!),
      ),
      // Rebuilt from the top when the language, the account or anything the whole app names has changed.
      home: ListenableBuilder(listenable: Listenable.merge([accounts, ?accounts.session]), builder: (context, _) => !accounts.ready
        ? Scaffold(body: Center(child: Image.asset('assets/brand/icon.png', width: 76, height: 76, excludeFromSemantics: true)))
        : accounts.session == null || accounts.adding ? LoginScreen(key: ValueKey('${accounts.returning?.key} ${accounts.adding}')) : Shell(key: ValueKey('${accounts.session!.account.key} $language'))),
    );
  }
}
