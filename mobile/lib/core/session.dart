import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

import 'api.dart';
import 'i18n.dart';
import 'models.dart';

/// Someone's sign-in on one server. The same person on two servers is two accounts, with nothing shared between them.
class Account {
  Account({required this.server, required this.userId, required this.name, required this.email, this.token});
  Account.from(Json json) : this(server: Uri.parse(json['server']), userId: json['userId'], name: json['name'], email: json['email'], token: json['token']);
  final Uri server;
  final String userId;
  String name, email;
  /// Null once the server has ended the session; the account stays so signing in again is one field.
  String? token;
  String get key => '${server.origin}|$userId';
  Json toJson() => {'server': '$server', 'userId': userId, 'name': name, 'email': email, 'token': token};
}

/// Something the server knows, by its address. Shows the saved copy first, then the fresh one.
class Resource extends ChangeNotifier {
  Resource(this._session, this.path, this._persist);
  final Session _session;
  final String path;
  final bool _persist;
  dynamic data;
  ApiError? error;
  bool stale = true;
  /// True once the server has answered in this session: what is shown is not only a saved copy.
  bool fresh = false;
  int _edits = 0;
  Future<void>? _running;

  Future<void> refresh() => _running ??= _load().whenComplete(() => _running = null);

  Future<void> _load() async {
    if (data == null && _persist) {
      data = await _session._readSaved(path);
      if (data != null && !_session._closed) notifyListeners();
    }
    while (!_session._closed) {
      final edits = _edits;
      stale = false;
      try {
        final answer = await _session.api.get(path);
        // Something was changed on screen while this was on its way: what came back is already old.
        if (edits != _edits) continue;
        data = answer;
        error = null;
        fresh = true;
        if (_persist) unawaited(_session._save(path, answer));
      } on ApiError catch (failure) {
        error = failure;
        stale = true;
        if (failure.status == 401) _session.onSignedOut();
      }
      break;
    }
    if (!_session._closed) notifyListeners();
  }

  void edit(void Function() change) {
    _edits++;
    change();
    notifyListeners();
  }
}

class Session extends ChangeNotifier {
  Session(this.account, {required this.onSignedOut}) : api = Api(account.server, account.token);
  final Account account;
  final Api api;
  final VoidCallback onSignedOut;
  final _resources = <String, Resource>{};
  Timer? _timer;
  int _ticks = 0;
  int? _seq;
  bool _closed = false, _syncing = false;
  Workspace? _workspace;
  Json? _workspaceJson;
  String? workspaceId;

  /// Called for each notification that arrives while the app is open.
  void Function(NoticeData notice)? onNotice;
  DateTime? _seenUntil;

  Resource resource(String path) => _resources.putIfAbsent(path, () {
    final keep = path == '/me' || path.startsWith('/me/notifications') || RegExp(r'^/w/[^/]+(/home|/cards/[^/?]+|/cards\?.*limit=1000.*)?$').hasMatch(path);
    return Resource(this, path, keep)..addListener(() => _changed(path));
  });

  Json? get me => resource('/me').data;
  Json get prefs => ((me?['user']?['prefs'] as Map?) ?? const {}).cast<String, dynamic>();
  String get userId => account.userId;
  List<Json> get workspaces => ((me?['workspaces'] as List?) ?? const []).cast<Json>();
  bool get pushReady => me?['server']?['push'] == true;
  int get maxUpload => (me?['server']?['maxUploadBytes'] as int?) ?? 50 << 20;
  int get unread => resource('/me/notifications').data?['unread'] ?? 0;
  String get base => '/w/$workspaceId';

  Workspace? get workspace {
    final json = workspaceId == null ? null : resource(base).data as Json?;
    if (!identical(json, _workspaceJson)) {
      _workspaceJson = json;
      _workspace = json == null ? null : Workspace(json);
    }
    return _workspace;
  }

  void _changed(String path) {
    if (_closed) return;
    if (path == '/me/notifications') _announce();
    if (path == '/me' || path == '/me/notifications' || path == base) notifyListeners();
  }

  /// Opens on the workspace used last, from the saved copy when there is one.
  Future<void> start({String? workspace}) async {
    final profile = resource('/me');
    profile.data ??= await _readSaved('/me');
    if (profile.data == null) {
      await profile.refresh();
    } else {
      unawaited(profile.refresh().then((_) => _afterProfile()));
    }
    workspaceId = workspace ?? me?['user']?['lastWorkspaceId'];
    if (workspaceId != null) unawaited(resource(base).refresh());
    unawaited(resource('/me/notifications').refresh());
    _afterProfile();
    notifyListeners();
    resume();
  }

  void _afterProfile() {
    if (me == null || _closed) return;
    account
      ..name = me!['user']['name']
      ..email = me!['user']['email'];
    if (workspaceId != null && workspaces.isNotEmpty && !workspaces.any((item) => item['id'] == workspaceId)) unawaited(openWorkspace(workspaces.first['id']));
    if (workspaceId == null && workspaces.isNotEmpty) unawaited(openWorkspace(workspaces.first['id']));
  }

  Future<void> openWorkspace(String id) async {
    if (id == workspaceId) return;
    workspaceId = id;
    _seq = null;
    notifyListeners();
    unawaited(api.call('PATCH', '/me', body: {'lastWorkspaceId': id}).then((_) {}, onError: (_) {}));
    await resource(base).refresh();
    notifyListeners();
  }

  /* ---- staying current --------------------------------------------------- */
  void resume() {
    if (_timer != null || _closed) return;
    _timer = Timer.periodic(const Duration(seconds: 7), (_) => _tick());
    _tick();
  }
  void pause() { _timer?.cancel(); _timer = null; }

  /// Moves on once a minute, so "today" and "overdue" stay true on a screen left open.
  final minute = ValueNotifier(DateTime.now().millisecondsSinceEpoch ~/ 60000);

  void _tick() {
    unawaited(sync());
    minute.value = DateTime.now().millisecondsSinceEpoch ~/ 60000;
    // Lateness comes with time, not with a change: ask for the home lists again every five minutes.
    if (_ticks % 43 == 42) unawaited(invalidate((path) => path == '$base/home'));
    if (_ticks++ % 4 == 0) unawaited(resource('/me/notifications').refresh());
  }

  Future<void> sync() async {
    final id = workspaceId;
    if (id == null || _syncing || _closed) return;
    _syncing = true;
    try {
      final since = _seq ?? workspace?.seq;
      if (since == null) return;
      final news = await api.get('/w/$id/sync?since=$since') as Json;
      if (id != workspaceId || _closed) return;
      _seq = news['seq'];
      // The server answers again: whatever failed while there was no connection is asked for once more.
      unawaited(invalidate((path) => _resources[path]?.error != null));
      if (news['seq'] == since) return;
      final everything = news['resync'] == true;
      final cards = (news['cardIds'] as List).cast<String>();
      await invalidate((path) => path.startsWith('/me/notifications') ||
          (path == '/w/$id' && (everything || news['workspace'] == true)) ||
          path.startsWith('/w/$id/cards?') || path == '/w/$id/home' || path.startsWith('/w/$id/activity') || path.startsWith('/w/$id/invites') ||
          (path.startsWith('/w/$id/cards/') && (everything || cards.any(path.endsWith))));
    } on ApiError catch (error) {
      if (error.status == 401) onSignedOut();
      // No longer a member: the profile knows where to go instead.
      if (error.status == 403 || error.status == 404) unawaited(resource('/me').refresh().then((_) => _afterProfile()));
    } finally {
      _syncing = false;
    }
  }

  Future<void> invalidate(bool Function(String path) which) async {
    final hit = _resources.values.where((item) => which(item.path)).toList();
    for (final item in hit) {
      item.stale = true;
    }
    await Future.wait(hit.where((item) => item.path == base || item.path == '/me/notifications' || _watchers.containsKey(item)).map((item) => item.refresh()));
  }

  final _watchers = <Resource, int>{};
  void watch(Resource item) {
    _watchers.update(item, (n) => n + 1, ifAbsent: () => 1);
    if (item.stale) unawaited(item.refresh());
  }
  void unwatch(Resource item) {
    final left = (_watchers[item] ?? 1) - 1;
    if (left > 0) { _watchers[item] = left; } else { _watchers.remove(item); }
  }

  void _announce() {
    final items = ((resource('/me/notifications').data?['items'] as List?) ?? const []).cast<Json>().map(NoticeData.new).toList();
    final newest = items.isEmpty ? DateTime(2000) : items.first.createdAt;
    final since = _seenUntil;
    _seenUntil = since == null || newest.isAfter(since) ? newest : since;
    if (since == null || onNotice == null) return;
    for (final item in items.where((item) => item.unread && item.createdAt.isAfter(since)).take(3).toList().reversed) {
      onNotice!(item);
    }
  }

  /* ---- changing things ---------------------------------------------------- */
  /// Rethrows, so the caller can say what went wrong; whatever was shown too early is fetched again.
  Future<dynamic> send(String method, String path, [Object? body]) async {
    try {
      final result = await api.call(method, '$base$path', body: body);
      unawaited(sync());
      return result;
    } on ApiError catch (error) {
      if (error.status == 401) onSignedOut();
      unawaited(invalidate((path) => path.startsWith('$base/')));
      rethrow;
    }
  }

  Future<void> savePrefs(Json changes) async {
    resource('/me').edit(() {
      final prefs = (me!['user']['prefs'] as Map).cast<String, dynamic>();
      changes.forEach((key, value) => value == null ? prefs.remove(key) : prefs[key] = value);
    });
    await api.call('PATCH', '/me', body: {'prefs': changes});
  }

  List<List<dynamic>> _listsIn(Resource item) {
    final data = item.data;
    if (data is! Map) return const [];
    if (item.path.startsWith('$base/cards?')) return [data['cards'] as List];
    if (item.path == '$base/home') return [for (final key in ['assigned', 'overdue', 'unassigned', 'stale', 'following']) data[key] as List];
    return const [];
  }

  /// Shows a change everywhere the card appears before the server has answered.
  /// Returns the way back, for when the change did not happen and there is no connection to ask again.
  VoidCallback patchCard(String id, Json changes) {
    final undo = <VoidCallback>[];
    for (final item in _resources.values.toList()) {
      final found = [for (final list in _listsIn(item)) ...list.cast<Json>().where((card) => card['id'] == id)];
      if (item.path == '$base/cards/$id' && item.data != null) found.add(item.data);
      if (found.isEmpty) continue;
      final before = [for (final card in found) (card, {for (final key in changes.keys) if (card.containsKey(key)) key: card[key]})];
      item.edit(() { for (final card in found) { card.addAll(changes); } });
      undo.add(() => item.edit(() { for (final (card, old) in before) { card.addAll(old); } }));
    }
    return () { for (final step in undo) { step(); } };
  }

  /// Moves a card on screen. Only lists in board order depend on where exactly it lands.
  VoidCallback placeCard(String id, Json changes, String? beforeId) {
    final undo = <VoidCallback>[];
    for (final item in _resources.values.where((item) => item.path.startsWith('$base/cards?') && item.path.contains('sort=position')).toList()) {
      final list = item.data?['cards'] as List?;
      final at = list?.indexWhere((card) => card['id'] == id) ?? -1;
      if (list == null || at < 0) continue;
      item.edit(() {
        final card = list.removeAt(at);
        final before = beforeId == null ? -1 : list.indexWhere((other) => other['id'] == beforeId);
        before < 0 ? list.add(card) : list.insert(before, card);
      });
      undo.add(() => item.edit(() {
        final now = list.indexWhere((card) => card['id'] == id);
        if (now >= 0) list.insert(at.clamp(0, list.length - 1), list.removeAt(now));
      }));
    }
    undo.add(patchCard(id, changes));
    return () { for (final step in undo) { step(); } };
  }

  /// The cards of a column in board order, if that board has been opened.
  List<String> orderOf(String columnId) => _ordered.map((list) => [for (final card in list) if (card['columnId'] == columnId) card['id'] as String]).where((ids) => ids.isNotEmpty).firstOrNull ?? const [];

  Iterable<List<Json>> get _ordered => _resources.values.where((item) => item.path.startsWith('$base/cards?') && item.path.contains('sort=position') && item.data != null).map((item) => (item.data['cards'] as List).cast<Json>());
  /// The card at the top of a column, if that board has been opened.
  String? firstIn(String columnId) => _ordered.expand((list) => list).where((card) => card['columnId'] == columnId).firstOrNull?['id'];

  void markRead({List<String>? ids, String? cardId, bool all = false}) {
    final item = resource('/me/notifications');
    if (item.data == null) return;
    final hit = (item.data['items'] as List).cast<Json>().where((note) => note['readAt'] == null && (all || (ids?.contains(note['id']) ?? false) || (cardId != null && note['cardId'] == cardId))).toList();
    // Older ones are not in the list here, but the server knows them.
    if (hit.isEmpty && !all && cardId == null) return;
    final before = item.data['unread'];
    item.edit(() {
      for (final note in hit) { note['readAt'] = DateTime.now().toUtc().toIso8601String(); }
      item.data['unread'] = all ? 0 : (item.data['unread'] as int) - hit.length;
    });
    unawaited(api.call('POST', '/me/notifications/read', body: {'ids': ?ids, 'cardId': ?cardId, if (all) 'all': true}).then((_) => invalidate((path) => path.startsWith('/me/notifications')), onError: (_) {
      item.edit(() {
        for (final note in hit) { note['readAt'] = null; }
        item.data['unread'] = before;
      });
    }));
  }

  /* ---- saved copies --------------------------------------------------------- */
  static Future<Directory> _root() async => Directory('${(await getApplicationSupportDirectory()).path}/saved');
  // The folder is named after server and person, so one account can never read another's copy.
  Future<Directory> _folder() async => Directory('${(await _root()).path}/${base64Url.encode(utf8.encode(account.key)).replaceAll('=', '')}');
  Future<File> _file(String path) async => File('${(await _folder()).path}/${path.replaceAll(RegExp('[^a-zA-Z0-9-]'), '_')}.json');
  Future<dynamic> _readSaved(String path) async {
    try { return jsonDecode(await (await _file(path)).readAsString()); } catch (_) { return null; }
  }
  Future<void> _save(String path, dynamic data) async {
    try {
      final file = await _file(path);
      if (_closed) return;
      await file.parent.create(recursive: true);
      final part = File('${file.path}.part');
      await part.writeAsString(jsonEncode(data));
      await part.rename(file.path);
    } catch (_) {/* A full disk must not stop the work. */}
  }
  Future<void> forgetSaved() async {
    try { await (await _folder()).delete(recursive: true); } catch (_) {/* Nothing was saved. */}
  }

  void close() { _closed = true; pause(); api.close(); }
}

/// Every account on this phone, kept in the system's encrypted storage.
class Accounts extends ChangeNotifier {
  static const _storage = FlutterSecureStorage();
  final list = <Account>[];
  Session? session;
  bool ready = false;
  /// Set while someone is adding another account next to the ones already here.
  bool adding = false;
  /// Filled in on the sign-in form: the server and address of an account whose session ended.
  Account? returning;

  Future<void> load() async {
    String? active;
    try {
      final saved = await _storage.read(key: 'accounts');
      if (saved != null) {
        final json = jsonDecode(saved) as Json;
        list.addAll((json['list'] as List).cast<Json>().map(Account.from));
        active = json['active'];
      }
    } catch (_) {
      // Restored to a new phone, the old encryption key is gone: start from the sign-in form.
      await _storage.deleteAll();
    }
    final account = list.where((item) => item.key == active && item.token != null).firstOrNull ?? list.where((item) => item.token != null).firstOrNull;
    if (account != null) { await use(account); } else { returning = list.firstOrNull; }
    ready = true;
    notifyListeners();
  }

  Future<void> _store() => _storage.write(key: 'accounts', value: jsonEncode({'active': session?.account.key, 'list': [for (final item in list) item.toJson()]}));

  Future<void> use(Account account, {String? workspace}) async {
    if (session?.account.key == account.key) return;
    if (account.token == null) { returning = account; adding = true; notifyListeners(); return; }
    session?.close();
    late final Session next;
    next = Session(account, onSignedOut: () => _ended(next));
    session = next..api.locale = language;
    adding = false;
    returning = null;
    await next.start(workspace: workspace);
    await _store();
    notifyListeners();
  }

  Future<void> signIn(Uri server, String email, String password) async {
    final door = Api(server)..locale = language;
    try {
      final token = (await door.call('POST', '/auth/login', body: {'email': email.trim(), 'password': password, 'client': 'mobile'}))['token'] as String;
      final inside = Api(server, token)..locale = language;
      final user = (await inside.get('/me'))['user'] as Json;
      inside.close();
      final account = Account(server: server, userId: user['id'], name: user['name'], email: user['email'], token: token);
      if (session?.account.key == account.key) { session!.close(); session = null; }
      list
        ..removeWhere((item) => item.key == account.key)
        ..add(account);
      await use(account);
    } finally {
      door.close();
    }
  }

  void _ended(Session which) {
    if (session != which) return;
    which.close();
    which.account.token = null;
    session = null;
    returning = which.account;
    unawaited(_store());
    notifyListeners();
  }

  Future<void> signOut() async {
    final current = session;
    if (current == null) return;
    // The server also forgets this phone, so notifications stop. Offline, the local sign-out still happens.
    try { await current.api.call('POST', '/me/logout', timeout: const Duration(seconds: 6)); } on ApiError {/* The session expires by itself. */}
    current.close();
    await current.forgetSaved();
    list.remove(current.account);
    session = null;
    returning = null;
    final next = list.where((item) => item.token != null).firstOrNull;
    if (next != null) await use(next);
    await _store();
    notifyListeners();
  }

  void startAdding() { adding = true; returning = null; notifyListeners(); }
  void stopAdding() { adding = false; returning = null; notifyListeners(); }
}
