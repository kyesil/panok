import 'dart:async';
import 'dart:io';

import 'api.dart';
import 'book.dart';
import 'disk.dart';
import 'models.dart';

/// The server, for someone signed in. When it cannot be reached, changes are done on a [Book] made from the saved copies,
/// wait here in order, and are sent before anything else once there is a connection again.
class SyncedApi extends Api {
  SyncedApi(super.server, super.token, {required this.userId, required this.folder});
  final String userId;
  final Future<Directory> Function() folder;

  static const patience = Duration(seconds: 10), _rest = Duration(seconds: 4), _tries = 8;
  /// Changes the server takes twice without harm, so one whose answer was lost can be sent again. Files and invitations need the connection.
  static final _canWait = RegExp(r'^/w/[^/]+/?(POST/(cards(/[^/]+/(move|subtasks|comments))?|boards(/[^/]+/columns)?|labels|contacts|organizations(/[^/]+/contacts)?)'
      r'|PATCH(/(boards/[^/]+(/columns/[^/]+)?|cards/[^/]+(/(subtasks|comments)/[^/]+)?|(organizations|contacts)/[^/]+))?'
      r'|DELETE/(boards/[^/]+/columns/[^/]+|cards/[^/]+(/(subtasks|comments)/[^/]+)?|(organizations|contacts)/[^/]+))$');

  late final Future<void> _ready = _load();
  final _queue = <Json>[];
  final _books = <String, Future<Book?>>{};
  /// Workspaces whose screens should ask again: after a change here, and once more when the server has everything.
  final _changedHere = <String>{}, _settled = <String>{};
  final _ours = Expando<bool>();
  JsonFile? _file;
  DateTime _restUntil = DateTime(0);
  Future<void>? _sending;
  Future<void> _turn = Future.value();

  Future<void> _load() async {
    _file = JsonFile(File('${(await folder()).path}/outbox.json'));
    final saved = await readJson(_file!.file);
    if (saved is Map) _queue.addAll((saved['queue'] as List).cast<Json>());
    waiting.value = _queue.length;
  }
  Future<void> _store() async {
    waiting.value = _queue.length;
    await _file!.write(() => {'queue': _queue});
  }

  static String? _placeOf(String path) => RegExp(r'^/w/([^/?]+)').firstMatch(path)?[1];
  static bool canWait(String method, String path) {
    final parts = path.split('?').first.split('/');
    return parts.length >= 3 && parts[1] == 'w' && _canWait.hasMatch('/w/${parts[2]}/$method${parts.skip(3).map((part) => '/$part').join()}');
  }

  @override
  bool fromServer(Object? answer) => answer == null || _ours[answer] != true;

  Future<dynamic> _ask(String method, String path, Object? body, Duration timeout) async {
    try {
      return await super.call(method, path, body: body, timeout: timeout);
    } on ApiError catch (error) {
      if (error.status == 0) _restUntil = DateTime.now().add(_rest);
      rethrow;
    }
  }

  @override
  Future<dynamic> call(String method, String path, {Object? body, Duration timeout = const Duration(seconds: 20)}) async {
    await _ready;
    final place = _placeOf(path);
    if (method == 'GET') {
      await _flush();
      final own = place != null && _queue.any((item) => _placeOf(item['path']) == place) ? await _answer(place, path) : null;
      if (own != null) { _ours[own] = true; return own; }
      final answer = await _ask(method, path, body, timeout);
      if (answer is Map && path.contains('/sync?') && _settled.remove(place)) answer['resync'] = true;
      return answer;
    }
    if (place == null || !canWait(method, path)) { await _flush(); return _ask(method, path, body, timeout); }
    // One after another: a change that timed out must not arrive after the one made next.
    final done = Completer<void>(), before = _turn;
    _turn = done.future;
    try {
      await before;
      final named = _named(method, path, body);
      await _flush();
      if (_queue.isEmpty && !DateTime.now().isBefore(_restUntil)) {
        try { return await _ask(method, path, named, patience); } on ApiError catch (error) { if (error.status != 0) rethrow; }
      }
      return await _keep(place, method, path, named);
    } finally {
      done.complete();
    }
  }

  /// Everything made here gets its id here.
  static Json _named(String method, String path, Object? body) => {
    if (method == 'POST' && !path.endsWith('/move')) 'id': newId(), if (method == 'POST' && path.endsWith('/boards')) 'columnIds': [for (var i = 0; i < 5; i++) newId()],
    ...?(body as Map?)?.cast<String, dynamic>(),
  };

  Future<dynamic> _keep(String place, String method, String path, Json body) async {
    dynamic answer;
    final book = await _book(place);
    // Something this phone has never seen in full is still sent. Only a clear "not possible" stops here.
    try { answer = book?.call(method, path, body); } on ApiError catch (error) { if (error.status == 409) rethrow; }
    answer ??= {'ok': true, 'id': ?body['id'], if (path.endsWith('/move')) ...{'version': 0, 'was': {'columnId': body['fromColumnId'] ?? body['columnId'], 'beforeId': null}}};
    // The version is one only this phone has counted.
    final kept = {...body}..remove(path.endsWith('/move') ? 'version' : '');
    // Several edits of one description are one change, made to the text that was there first.
    final sameText = method != 'PATCH' || !kept.containsKey('description') ? null : _queue.skip(_sending == null ? 0 : 1).where((item) => item['path'] == path && (item['body'] as Map).containsKey('description')).lastOrNull;
    if (sameText != null) { sameText['body']['description'] = kept.remove('description'); kept.remove('descriptionWas'); }
    final entry = {'method': method, 'path': path, 'body': kept};
    if (sameText == null || kept.isNotEmpty) _queue.add(entry);
    try {
      await _store();
    } on FileSystemException {
      _queue.remove(entry);
      _books.remove(place);
      waiting.value = _queue.length;
      throw const ApiError('phone_full', 507);
    }
    _changedHere.add(place);
    return answer;
  }

  /* ---- sending ---------------------------------------------------------------- */
  Future<void> _flush() => _queue.isEmpty || DateTime.now().isBefore(_restUntil) ? Future.value() : _sending ??= _send().whenComplete(() => _sending = null);

  Future<void> _send() async {
    while (_queue.isNotEmpty) {
      final item = _queue.first, place = _placeOf(item['path'])!;
      try {
        await _ask(item['method'], item['path'], item['body'], patience);
      } on ApiError catch (error) {
        if (error.status == 0) return;
        // Signed out: the changes stay, for when the same person signs in again.
        if (error.status == 401) rethrow;
        if (error.status == 429 || error.status >= 500) {
          item['tries'] = (item['tries'] as int? ?? 0) + 1;
          if (item['tries'] < _tries) { _restUntil = DateTime.now().add(_rest * 2); await _quietly(_store); return; }
        }
        final better = await _settle(item, error);
        if (better == null) return;
        if (!better) { _books.remove(place); onLost?.call(error); }
      }
      _queue.remove(item);
      _settled.add(place);
      await _quietly(_store);
    }
    _books.clear();
  }

  /// A refusal that is none: true when nothing is lost, false when the change cannot be made any more, null when the connection went away meanwhile.
  Future<bool?> _settle(Json item, ApiError error) async {
    final body = item['body'] as Map, path = item['path'] as String;
    if (item['method'] == 'DELETE' && error.status == 404) return true;
    if (error.code != 'conflict') return false;
    try {
      // The answer to an earlier try was lost, and the card stands where it was meant to go.
      if (path.endsWith('/move')) return (await _ask('GET', path.substring(0, path.length - 5), null, patience))['columnId'] == body['columnId'];
      final theirs = error.details?['description'];
      if (theirs is! String) return false;
      if (theirs == body['description']) return true;
      // Both wrote: both texts stay, theirs first.
      await _ask('PATCH', path, {...body, 'description': '$theirs\n\n${body['description']}', 'descriptionWas': theirs}, patience);
      return true;
    } on ApiError catch (again) {
      return again.status == 0 ? null : false;
    }
  }
  static Future<void> _quietly(Future<void> Function() work) async { try { await work(); } on FileSystemException {/* Sent again at worst, which the server takes. */} }

  /* ---- answering without a connection --------------------------------------------- */
  Future<Object?> _answer(String place, String path) async {
    final uri = Uri.parse(path), book = await _book(place);
    if (book == null) return null;
    if (uri.pathSegments.last == 'sync') return {'seq': int.parse(uri.queryParameters['since']!), 'resync': _changedHere.remove(place), 'workspace': false, 'boardIds': const <String>[], 'cardIds': const <String>[]};
    final Object? answer;
    try { answer = book.call('GET', path); } on ApiError { return null; }
    // Half a board would look like all of it, and "nothing found" may only mean "not known here".
    if (uri.pathSegments.last == 'cards' && (_wholeBoard.hasMatch(path) || (answer as Map)['total'] == 0) && !await File('${(await folder()).path}/${fileName(path)}').exists()) return null;
    return answer;
  }
  static final _wholeBoard = RegExp(r'/cards\?boardIds=([^&,]+)&status=all&sort=position&limit=1000$');

  Future<Book?> _book(String place) => _books[place] ??= _open(place);
  Future<Book?> _open(String place) async {
    final home = await folder(), start = fileName('/w/$place').replaceAll('.json', '');
    final workspace = await readJson(File('${home.path}/$start.json'));
    if (workspace is! Json) return null;
    final me = await readJson(File('${home.path}/${fileName('/me')}')), today = await readJson(File('${home.path}/${start}_home.json'));
    final book = Book(partial: true, seq: workspace['seq'], workspace: workspace, me: me is Map ? (me['user'] as Map).cast<String, dynamic>() : {'id': userId, 'name': ''}, recent: today is Map ? (today['recent'] as List).cast<Json>().toList() : null);

    // Whole boards first: they say in which order cards stand, and what is no longer there.
    final whole = <String, ({DateTime at, Set<String> ids})>{};
    final boards = [...workspace['boards'] as List, ...workspace['archivedBoards'] as List].cast<Json>();
    for (final board in boards) {
      final file = File('${home.path}/${fileName('/w/$place/cards?boardIds=${board['id']}&status=all&sort=position&limit=1000')}'), list = await readJson(file);
      if (list is! Map) continue;
      final cards = (list['cards'] as List).cast<Json>();
      whole[board['id']] = (at: await file.lastModified(), ids: {for (final card in cards) card['id'] as String});
      cards.forEach(book.learn);
    }
    await for (final file in home.list()) {
      final name = file.uri.pathSegments.last;
      if (file is! File || !name.endsWith('.json') || !(name.startsWith('${start}_cards_') || name == '${start}_home.json')) continue;
      final at = await file.lastModified(), json = await readJson(file);
      if (json is! Map) continue;
      final cards = json['cards'] is List ? json['cards'] as List : json['columnId'] != null ? [json] : [for (final key in ['assigned', 'overdue', 'unassigned', 'stale', 'following']) ...?json[key] as List?];
      for (final card in cards.cast<Json>()) {
        final board = whole[card['boardId']];
        if (board != null && card['archivedAt'] == null && !board.ids.contains(card['id']) && at.isBefore(board.at)) continue;
        book.learn(card);
      }
    }
    for (final item in _queue.where((item) => _placeOf(item['path']) == place).toList()) {
      try { book.call(item['method'], item['path'], item['body']); } on ApiError {/* The server will say. */}
    }
    return book;
  }
}
