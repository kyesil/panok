import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api.dart';
import 'disk.dart';
import 'i18n.dart';
import 'models.dart';
import 'outbox.dart';
import 'phone.dart';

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
  /// Not signed in: everything stays on this phone.
  bool get onPhone => server == PhoneApi.address;
  Json toJson() => {'server': '$server', 'userId': userId, 'name': name, 'email': email, 'token': token};
}

/// Where the news is. It says that this app knows summaries, which have no card to open; older ones do not and are spared them.
const noticesPath = '/me/notifications?summaries=true';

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
        if (_persist && _session.api.fromServer(answer)) unawaited(_session._save(path, answer));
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
  Session(this.account, {required this.onSignedOut, Api? api}) : api = api ?? SyncedApi(account.server, account.token, userId: account.userId, folder: () => savedFolder(account.key));
  final Account account;
  final Api api;
  final VoidCallback onSignedOut;
  final _resources = <String, Resource>{};
  Timer? _timer;
  int _ticks = 0;
  int? _seq;
  bool _closed = false, _syncing = false;
  /// Conversations with Panok waiting for an answer this app asked for.
  final asking = <String>{};
  Workspace? _workspace;
  Json? _workspaceJson;
  String? workspaceId;

  /// Called for each notification that arrives while the app is open.
  void Function(NoticeData notice)? onNotice;
  DateTime? _seenUntil;

  Resource resource(String path) => _resources.putIfAbsent(path, () {
    final keep = path == '/me' || path.startsWith('/me/notifications') || RegExp(r'^/w/[^/]+(/home|/activity\?of=.*|/cards/[^/?]+|/cards\?.*limit=1000.*|/files\?limit=60|/ai/talks(/[^/]+)?)?$').hasMatch(path);
    return Resource(this, path, keep)..addListener(() => _changed(path));
  });

  Json? get me => resource('/me').data;
  Json get prefs => ((me?['user']?['prefs'] as Map?) ?? const {}).cast<String, dynamic>();
  String get userId => account.userId;
  List<Json> get workspaces => ((me?['workspaces'] as List?) ?? const []).cast<Json>();
  bool get mailReady => me?['server']?['mail'] == true;
  bool get pushReady => me?['server']?['push'] == true;
  int get maxUpload => (me?['server']?['maxUploadBytes'] as int?) ?? 50 << 20;
  int get unread => resource(noticesPath).data?['unread'] ?? 0;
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
    if (path == noticesPath) _announce();
    if (path == '/me' || path == noticesPath || path == base) notifyListeners();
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
    unawaited(resource(noticesPath).refresh());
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
    if (_ticks++ % 4 == 0) unawaited(resource(noticesPath).refresh());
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
      if (news['seq'] == since && news['resync'] != true) return;
      final everything = news['resync'] == true;
      final cards = (news['cardIds'] as List).cast<String>();
      await invalidate((path) => path.startsWith('/me/notifications') ||
          (path == '/w/$id' && (everything || news['workspace'] == true)) ||
          path.startsWith('/w/$id/cards?') || path.startsWith('/w/$id/files') || path == '/w/$id/home' || path.startsWith('/w/$id/activity') || path.startsWith('/w/$id/events') || path.startsWith('/w/$id/invites') ||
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
    await Future.wait(hit.where((item) => item.path == base || item.path == noticesPath || _watchers.containsKey(item)).map((item) => item.refresh()));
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
    final items = ((resource(noticesPath).data?['items'] as List?) ?? const []).cast<Json>().map(NoticeData.new).toList();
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
    if (item.path == '$base/home') return [for (final key in ['open', 'done', 'assigned', 'overdue', 'unassigned', 'stale', 'following']) if (data[key] case final List list) list];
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
    final item = resource(noticesPath);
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
  Future<File> _file(String path) async => File('${(await savedFolder(account.key)).path}/${fileName(path)}');
  Future<dynamic> _readSaved(String path) async => readJson(await _file(path));
  Future<void> _save(String path, dynamic data) async {
    try {
      final file = await _file(path);
      if (!_closed) await writeJson(file, data);
    } catch (_) {/* A full disk must not stop the work. */}
  }
  Future<void> forgetSaved() async {
    try { await (await savedFolder(account.key)).delete(recursive: true); } catch (_) {/* Nothing was saved. */}
  }

  void close() { _closed = true; pause(); api.close(); }
}

/// Every account on this phone, kept in the system's encrypted storage. Work done without an account is one more entry in the list.
class Accounts extends ChangeNotifier {
  static const _storage = FlutterSecureStorage();
  final list = <Account>[];
  Session? session;
  bool ready = false;
  /// Set while someone is adding another account next to the ones already here.
  bool adding = false;
  /// Filled in on the sign-in form: the server and address of an account whose session ended.
  Account? returning;
  /// What was written on this phone without signing in, until it has moved into an account.
  PhoneApi? _phone;
  Timer? _later;
  /// True while that work is on its way into the account.
  bool moving = false;
  /// Called when it has arrived, or with the reason it cannot.
  void Function(ApiError? problem)? onMoved;

  Account? get phone => list.where((item) => item.onPhone).firstOrNull;
  /// Signing in will bring something along.
  bool get bringsWork => phone != null && !_phone!.book.untouched;

  Account _entry(PhoneApi phone) => Account(server: PhoneApi.address, userId: phone.userId, name: phone.book.me['name'], email: '', token: '');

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
    if (_phone = await PhoneApi.open() case final phone?) {
      // Signed out before everything had moved: it is this phone's again.
      if (phone.joining != null && !list.any((item) => item.key == phone.joining)) await phone.join(null, imported: phone.imported);
      if (phone.joining == null) list.add(_entry(phone));
    }
    final account = list.where((item) => item.key == active && item.token != null).firstOrNull ?? list.where((item) => item.token != null).firstOrNull;
    if (account != null) { await use(account); } else { returning = list.firstOrNull; }
    ready = true;
    notifyListeners();
    unawaited(_bring());
  }

  Future<void> _store() => _storage.write(key: 'accounts', value: jsonEncode({'active': session?.account.key, 'list': [for (final item in list) if (!item.onPhone) item.toJson()]}));

  Future<void> use(Account account, {String? workspace}) async {
    if (session?.account.key == account.key) { stopAdding(); return; }
    if (account.token == null) { returning = account; adding = true; notifyListeners(); return; }
    session?.close();
    late final Session next;
    next = Session(account, api: account.onPhone ? _phone : null, onSignedOut: () => _ended(next));
    session = next..api.locale = language;
    adding = false;
    returning = null;
    await next.start(workspace: workspace);
    await _store();
    notifyListeners();
    unawaited(_bring());
  }

  /// Starts without an account.
  Future<void> stayOnPhone() async {
    final phone = _phone ??= await PhoneApi.create();
    if (this.phone == null) list.add(_entry(phone));
    await use(this.phone!);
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
      await _promise(account);
      await use(account);
    } finally {
      door.close();
    }
  }

  /// Notes on disk that this phone's work belongs to [account] from now on, so nothing that happens on the way can lose or double it.
  Future<void> _promise(Account account) async {
    final phone = _phone, entry = this.phone;
    if (phone == null || entry == null) return;
    if (session?.account == entry) { session!.close(); session = null; }
    list.remove(entry);
    if (phone.book.untouched) { _phone = null; await phone.destroy(); return; }
    await phone.join(account.key, imported: phone.imported);
  }

  /// Moves this phone's work into the account now in use. Interrupted, it goes on where it stopped.
  Future<void> _bring() async {
    _later?.cancel();
    final phone = _phone, to = session;
    if (phone == null || to == null || moving || phone.joining != to.account.key) return;
    moving = true;
    notifyListeners();
    ApiError? problem;
    try {
      if (!phone.imported) {
        await to.api.call('POST', '/me/import', body: phone.book.export(), timeout: const Duration(minutes: 2));
        await phone.join(to.account.key, imported: true);
      }
      for (final (:card, :file, :blob) in await phone.unsent()) {
        final path = card == null ? '/w/${phone.book.id}/files' : '/w/${phone.book.id}/cards/$card/files';
        final target = await to.api.call('POST', path, body: {for (final key in ['id', 'name', 'mime', 'size']) key: file[key]});
        if (target['ready'] != true) {
          await to.api.put(target['url'], blob.openRead(), file['size'], (target['headers'] as Map? ?? const {}).cast<String, String>());
          await to.api.call('POST', '$path/${file['id']}/done', body: const {});
        }
        await blob.delete();
      }
      _phone = null;
      await phone.destroy();
      if (session == to) {
        await to.resource('/me').refresh();
        await to.openWorkspace(phone.book.id);
        onMoved?.call(null);
      }
    } on ApiError catch (error) {
      problem = error;
    } on FileSystemException {
      problem = const ApiError('server_error', 0);
    } finally {
      moving = false;
    }
    if (problem != null && [400, 404, 413].contains(problem.status) && problem.code != 'upload_incomplete') {
      // Refused for good. It stays here as it was, still open to its owner.
      await phone.join(null, imported: phone.imported);
      list.add(_entry(phone));
      onMoved?.call(problem);
    } else if (problem != null) {
      _later = Timer(const Duration(seconds: 30), _bring);
    }
    notifyListeners();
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

  /// [delete] closes the account on the server for good; that has to succeed before anything here is forgotten.
  Future<void> signOut({String? delete}) async {
    final current = session;
    if (current == null || current.account.onPhone) return;
    if (delete != null) {
      await current.api.call('DELETE', '/me', body: {'password': delete});
    } else {
      // The server also forgets this phone, so notifications stop. Offline, the local sign-out still happens.
      try { await current.api.call('POST', '/me/logout', timeout: const Duration(seconds: 6)); } on ApiError {/* The session expires by itself. */}
    }
    current.close();
    await current.forgetSaved();
    list.remove(current.account);
    session = null;
    returning = null;
    if (_phone case final phone? when phone.joining == current.account.key) { await phone.join(null, imported: phone.imported); list.add(_entry(phone)); }
    final next = list.where((item) => item.token != null).firstOrNull;
    if (next != null) await use(next);
    await _store();
    notifyListeners();
  }

  void startAdding() { adding = true; returning = null; notifyListeners(); }
  void stopAdding() { adding = false; returning = null; notifyListeners(); }
}
