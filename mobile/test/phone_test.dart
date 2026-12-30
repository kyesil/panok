import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:panok/core/api.dart';
import 'package:panok/core/book.dart';
import 'package:panok/core/disk.dart';
import 'package:panok/core/i18n.dart';
import 'package:panok/core/models.dart';
import 'package:panok/core/outbox.dart';
import 'package:panok/core/phone.dart';
import 'package:panok/core/session.dart';

final _messages = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;

/// Work without an account, work without a connection, and the way from one to the other.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late Directory folder;
  final vault = <String, String>{};
  setUp(() async {
    HttpOverrides.global = null;
    language = 'tr';
    folder = await Directory.systemTemp.createTemp('panok');
    vault.clear();
    _messages.setMockMethodCallHandler(const MethodChannel('plugins.flutter.io/path_provider'), (_) async => folder.path);
    _messages.setMockMethodCallHandler(const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'), (call) async {
      final input = call.arguments as Map;
      switch (call.method) { case 'write': vault[input['key']] = input['value']; case 'read': return vault[input['key']]; case 'deleteAll': vault.clear(); }
      return null;
    });
  });

  group('on the phone', () {
    test('cards, their contents and files are kept and found again after a restart', () async {
      final phone = await PhoneApi.create(), at = '/w/${phone.book.id}', board = phone.book.workspace['boards'][0] as Json, columns = board['columns'] as List;
      expect(columns.map((column) => column['name']), ['Plan', 'Bekliyor', 'Yapılıyor', 'Bitti', 'İptal']);
      final card = await phone.call('POST', '$at/cards', body: {'id': newId(), 'title': 'Çınarköy ölçümü', 'boardId': board['id'], 'assigneeIds': [phone.userId]});
      expect(card['number'], 1);
      await phone.call('POST', '$at/cards/${card['id']}/subtasks', body: {'title': 'Fotoğraf'});
      await phone.call('POST', '$at/cards/${card['id']}/comments', body: {'body': 'Bitti sayılır'});
      await phone.call('POST', '$at/cards/${card['id']}/move', body: {'columnId': columns[3]['id'], 'beforeId': null, 'fromColumnId': columns[0]['id']});
      final target = await phone.call('POST', '$at/cards/${card['id']}/files', body: {'name': 'a.txt', 'mime': 'text/plain', 'size': 3});
      await phone.put(target['url'], Stream.value([1, 2, 3]), 3, const {});
      await phone.call('POST', '$at/cards/${card['id']}/files/${target['id']}/done', body: const {});

      final again = (await PhoneApi.open())!, open = await again.get('$at/cards/${card['id']}');
      expect([open['title'], open['columnId'], open['completedAt'] != null, open['subtasks'].length, open['comments'].length, open['files'][0]['name']], ['Çınarköy ölçümü', columns[3]['id'], true, 1, 1, 'a.txt']);
      expect((open['activity'] as List).map((entry) => entry['type']), ['file.added', 'card.completed', 'comment.added', 'subtask.added', 'card.assigned', 'card.created']);
      expect((await again.get('$at/cards?q=cinarkoy&status=done'))['total'], 1);
      final copy = File('${folder.path}/copy');
      await again.download('$at/cards/${card['id']}/files/${target['id']}?download=1', copy);
      expect(await copy.readAsBytes(), [1, 2, 3]);
      await again.call('DELETE', '$at/cards/${card['id']}/files/${target['id']}');
      expect(await again.unsent(), isEmpty);
    });

    test('what happened is found by its kind, its day and its words', () async {
      final phone = await PhoneApi.create(), at = '/w/${phone.book.id}', board = phone.book.workspace['boards'][0] as Json;
      final card = await phone.call('POST', '$at/cards', body: {'id': newId(), 'title': 'Pompa', 'boardId': board['id']});
      await phone.call('POST', '$at/cards/${card['id']}/comments', body: {'body': '${'Uzun bir not. ' * 20}Vana SÖKÜLDÜ'});
      await phone.call('PATCH', '$at/cards/${card['id']}', body: {'title': 'Pompa istasyonu'});
      Future<List<Object?>> ask(String query) async => [for (final item in (await phone.get('$at/events?$query'))['items']) item['type']];
      expect(await ask(''), ['card.renamed', 'comment.added', 'card.created']);
      expect(await ask('kinds=comment,file'), ['comment.added']);
      expect(await ask('q=vana%20sokuldu'), ['comment.added']);
      expect(await ask('q=${board['id']}'), isEmpty);
      final tomorrow = DateTime.now().add(const Duration(days: 1)).toUtc().toIso8601String();
      expect([(await ask('to=$tomorrow')).length, await ask('from=$tomorrow')], [3, isEmpty]);
      final page = await phone.get('$at/events?limit=2') as Json;
      expect([page['more'], await ask('before=${page['items'][1]['id']}')], [true, ['card.created']]);
    });

    test('files without a card, people without an institution, and the first words of a description', () async {
      final phone = await PhoneApi.create(), at = '/w/${phone.book.id}', board = phone.book.workspace['boards'][0] as Json;
      final target = await phone.call('POST', '$at/files', body: {'name': 'Şartname.txt', 'mime': 'text/plain', 'size': 3});
      expect((await phone.get('$at/files?limit=60'))['total'], 0, reason: 'not there until it has arrived');
      await phone.put(target['url'], Stream.value([1, 2, 3]), 3, const {});
      await phone.call('POST', '$at/files/${target['id']}/done', body: const {});
      final person = await phone.call('POST', '$at/contacts', body: {'name': 'Hakan Aydın'});
      final card = await phone.call('POST', '$at/cards', body: {'id': newId(), 'title': 'Ölçüm', 'boardId': board['id'], 'contactId': person['id'], 'description': '## Not\n\n- **Kuzey** tarafı'});

      final again = (await PhoneApi.open())!, listed = await again.get('$at/files?q=sartname');
      expect([listed['total'], listed['files'][0]['cardId'], listed['files'][0]['name']], [1, null, 'Şartname.txt']);
      final row = CardData((await again.get('$at/cards?ids=${card['id']}&status=all'))['cards'][0] as Json);
      expect([row.contactId, row.organizationId, row.excerpt], [person['id'], null, 'Not Kuzey tarafı']);
      final home = await again.get('$at/home');
      expect([home['openTotal'], home['open'][0]['id']], [1, card['id']]);
      await again.call('DELETE', '$at/files/${target['id']}');
      expect((await again.get('$at/files'))['total'], 0);
    });

    test('what a screen does to an answer does not change the book', () async {
      final phone = await PhoneApi.create(), at = '/w/${phone.book.id}';
      await phone.call('POST', '$at/labels', body: {'name': 'Acil', 'color': 'rose'});
      ((await phone.get(at))['labels'] as List).clear();
      expect((await phone.get(at))['labels'], hasLength(1));
    });

    test('a reminder that has come due shows once', () async {
      final phone = await PhoneApi.create(), at = '/w/${phone.book.id}';
      await phone.call('POST', '$at/cards', body: {'title': 'Ara', 'boardId': phone.book.workspace['boards'][0]['id'], 'dueAt': DateTime.now().add(const Duration(minutes: 5)).toUtc().toIso8601String(), 'dueHasTime': true, 'remindMinutes': 10});
      expect((await phone.get('/me/notifications'))['unread'], 1);
      expect((await phone.get('/me/notifications'))['items'], hasLength(1));
      await phone.call('POST', '/me/notifications/read', body: {'all': true});
      expect((await (await PhoneApi.open())!.get('/me/notifications'))['unread'], 0);
    });
  });

  group('without a connection', () {
    const at = '/w/w';
    late _Server server;
    late SyncedApi api;
    Future<Directory> home() async => folder;
    Future<void> save(String path, Object data) => writeJson(File('${folder.path}/${fileName(path)}'), data);
    Json card(String id, String column, {int version = 1}) => {'id': id, 'number': 1, 'title': id, 'columnId': column, 'boardId': 'b', 'version': version, 'archivedAt': null, 'completedAt': null, 'dueAt': null, 'lastActivityAt': '2026-01-01T00:00:00Z', 'lastMovedAt': '2026-01-01T00:00:00Z', 'createdAt': '2026-01-01T00:00:00Z', 'assigneeIds': <String>[], 'labelIds': <String>[], 'watcherIds': <String>[], 'subtasksDone': 0, 'subtasksTotal': 0, 'commentCount': 0, 'fileCount': 0, 'hasDescription': false, 'lastActivity': null};
    SyncedApi fresh() => SyncedApi(server.address, 't', userId: 'u', folder: home);
    const list = '$at/cards?boardIds=b&status=all&sort=position&limit=1000';
    /// Past the short pause after a failure.
    Future<void> rest() => Future<void>.delayed(const Duration(milliseconds: 4100));

    setUp(() async {
      server = await _Server.start();
      api = fresh();
      await save('/me', {'user': {'id': 'u', 'name': 'Ayşe'}});
      await save(at, {'id': 'w', 'name': 'Ekip', 'seq': 5, 'boards': [{'id': 'b', 'name': 'Pano', 'color': 'sage', 'columns': [{'id': 'x', 'name': 'Plan', 'kind': 'normal'}, {'id': 'y', 'name': 'Bitti', 'kind': 'done'}]}], 'archivedBoards': <Json>[], 'labels': <Json>[], 'members': [{'id': 'u', 'name': 'Ayşe'}], 'organizations': <Json>[], 'contacts': <Json>[]});
      await save(list, {'cards': [card('1', 'x'), card('2', 'x')], 'total': 2});
      await save('$at/cards/1', {...card('1', 'x'), 'description': 'eski', 'subtasks': <Json>[], 'comments': <Json>[], 'files': <Json>[], 'activity': <Json>[]});
    });
    tearDown(() async { api.close(); await server.stop(); });

    test('changes are done here, survive a restart, and are sent in order', () async {
      server.away = true;
      final made = await api.call('POST', '$at/cards', body: {'title': 'Yeni', 'boardId': 'b'});
      await api.call('POST', '$at/cards/1/move', body: {'columnId': 'y', 'beforeId': null, 'fromColumnId': 'x', 'version': 1});
      await api.call('POST', '$at/cards/1/comments', body: {'body': 'Sahadan'});
      expect(api.waiting.value, 3);
      api.close();
      api = fresh();
      final shown = await api.get(list);
      expect(api.fromServer(shown), isFalse);
      expect([for (final item in shown['cards'] as List) '${item['title']} ${item['columnId']}'], ['2 x', 'Yeni x', '1 y']);
      expect((await api.get('$at/cards/1'))['comments'][0]['body'], 'Sahadan');
      expect((await api.get('$at/sync?since=5'))['seq'], 5);

      server.away = false;
      await rest();
      final news = await api.get('$at/sync?since=5');
      expect(server.changes.map((entry) => '${entry.$1} ${entry.$2}'), ['POST $at/cards', 'POST $at/cards/1/move', 'POST $at/cards/1/comments']);
      expect(server.changes.first.$3['id'], made['id']);
      expect(server.changes[1].$3.containsKey('version'), isFalse);
      expect([api.waiting.value, news['resync'], api.fromServer(news)], [0, true, true]);
      expect((await readJson(File('${folder.path}/outbox.json')))['queue'], isEmpty);
    });

    test('the same change is not applied twice to a saved copy', () async {
      server.away = true;
      final session = Session(Account(server: server.address, userId: 'u', name: 'A', email: '', token: 't'), onSignedOut: () {})..workspaceId = 'w';
      final own = await savedFolder(session.account.key);
      await own.create(recursive: true);
      for (final file in folder.listSync().whereType<File>()) { await file.copy('${own.path}/${file.uri.pathSegments.last}'); }
      final item = session.resource('$at/cards/1');
      await item.refresh();
      await session.send('POST', '/cards/1/subtasks', {'title': 'Bir'});
      await item.refresh();
      expect(item.data['subtasks'], hasLength(1));
      expect(((await readJson(File('${own.path}/${fileName('$at/cards/1')}')))['subtasks'] as List), isEmpty);
      session.close();
    });

    test('a text changed on both sides keeps both, and a lost answer is not a conflict', () async {
      server.away = true;
      await api.call('PATCH', '$at/cards/1', body: {'description': 'benim', 'descriptionWas': 'eski'});
      await api.call('PATCH', '$at/cards/1', body: {'description': 'benim son', 'descriptionWas': 'benim'});
      await api.call('POST', '$at/cards/1/move', body: {'columnId': 'y', 'beforeId': null, 'fromColumnId': 'x'});
      expect(api.waiting.value, 2);
      final lost = <ApiError>[];
      api.onLost = lost.add;
      server
        ..away = false
        ..answer = (method, path, body) {
          if (method == 'PATCH' && body['descriptionWas'] != 'onların') return (409, {'error': {'code': 'conflict', 'details': {'description': 'onların'}}});
          if (path.endsWith('/move')) return (409, {'error': {'code': 'conflict'}});
          return (200, {...card('1', 'y'), 'ok': true, 'seq': 6, 'cardIds': <String>[]});
        };
      await rest();
      await api.get('$at/sync?since=5');
      expect(server.changes.where((entry) => entry.$1 == 'PATCH').last.$3['description'], 'onların\n\nbenim son');
      expect([lost.length, api.waiting.value], [0, 0]);
    });

    test('what became impossible is said, the rest still goes, and a session that ended keeps it', () async {
      server.away = true;
      await api.call('PATCH', '$at/cards/2', body: {'title': 'silinen kart'});
      await api.call('PATCH', '$at/cards/1', body: {'title': 'kalan'});
      final lost = <ApiError>[];
      api.onLost = lost.add;
      server
        ..away = false
        ..answer = (_, _, _) => (401, {'error': {'code': 'unauthorized'}});
      await rest();
      await expectLater(api.get('$at/sync?since=5'), throwsA(predicate((ApiError error) => error.status == 401)));
      expect(api.waiting.value, 2);
      server.answer = (_, path, _) => path.endsWith('/2') ? (404, {'error': {'code': 'not_found'}}) : null;
      await api.get('$at/sync?since=5');
      expect([lost.single.code, api.waiting.value], ['not_found', 0]);
    });

    test('files and invitations need the connection; refusals stay refusals', () async {
      server.away = true;
      await expectLater(api.call('POST', '$at/cards/1/files', body: {'name': 'a'}), throwsA(predicate((ApiError error) => error.code == 'offline')));
      await expectLater(api.call('POST', '$at/invites', body: {'email': 'a'}), throwsA(isA<ApiError>()));
      server
        ..away = false
        ..answer = (_, _, _) => (400, {'error': {'code': 'invalid'}});
      await rest();
      await expectLater(api.call('POST', '$at/labels', body: {'name': ''}), throwsA(predicate((ApiError error) => error.code == 'invalid')));
      expect(api.waiting.value, 0);
      expect(SyncedApi.canWait('DELETE', '$at/boards/b/columns/x?moveTo=y'), isTrue);
      expect(SyncedApi.canWait('PATCH', at), isTrue);
      expect(SyncedApi.canWait('POST', '$at/ai/ask'), isFalse);
      expect(SyncedApi.canWait('POST', '$at/files'), isFalse);
      expect(SyncedApi.canWait('POST', '$at/contacts'), isTrue);
    });
  });

  group('signing in', () {
    test('brings the work along, files too, however often it is interrupted', () async {
      final server = await _Server.start(), accounts = Accounts();
      await accounts.load();
      expect(accounts.session, isNull);
      await accounts.stayOnPhone();
      final here = accounts.session!, at = here.base, id = here.workspaceId!;
      await here.resource(at).refresh();
      final made = await here.send('POST', '/cards', {'title': 'Taşınacak', 'boardId': here.workspace!.boards.first.id});
      final target = await here.send('POST', '/cards/${made['id']}/files', {'name': 'a.txt', 'mime': 'text/plain', 'size': 3});
      await here.api.put(target['url'], Stream.value([1, 2, 3]), 3, const {});
      await here.send('POST', '/cards/${made['id']}/files/${target['id']}/done', const {});
      expect(accounts.bringsWork, isTrue);

      var full = true;
      server.answer = (method, path, body) => switch (path) {
        '/auth/login' => (200, {'token': 't'}),
        '/me' => (200, {'user': {'id': 'u', 'name': 'Ayşe', 'email': 'a@panok.test', 'lastWorkspaceId': id, 'prefs': <String, dynamic>{}}, 'workspaces': [{'id': id, 'name': 'Kişisel'}]}),
        _ when path.endsWith('/files') && full => (503, {'error': {'code': 'server_error'}}),
        _ when path.endsWith('/files') => (201, {'id': body['id'], 'url': '/api/upload/x', 'headers': <String, String>{}}),
        _ => null,
      };
      await accounts.signIn(server.address, 'a@panok.test', 'x');
      while (accounts.moving) { await Future<void>.delayed(const Duration(milliseconds: 20)); }
      // The cards have arrived, the file has not: nothing on this phone may be gone yet.
      expect((await PhoneApi.open())!.imported, isTrue);
      expect(accounts.phone, isNull);
      accounts.session!.close();

      full = false;
      final later = Accounts();
      final arrived = Completer<ApiError?>();
      later.onMoved = arrived.complete;
      await later.load();
      expect(await arrived.future, isNull);
      expect(server.changes.where((entry) => entry.$2 == '/me/import'), hasLength(1));
      final sent = server.changes.firstWhere((entry) => entry.$2 == '/me/import').$3;
      expect([sent['id'], sent['cards'][0]['title'], sent['cards'][0]['mine']], [id, 'Taşınacak', false]);
      expect(server.changes.map((entry) => entry.$2), containsAllInOrder(['/upload/x', '$at/cards/${made['id']}/files/${target['id']}/done']));
      expect([await PhoneApi.open(), later.list.length, later.session!.workspaceId], [null, 1, id]);
      later.session!.close();
      await server.stop();
    });

    test('leaves it on the phone when the server refuses, and brings nothing when nothing was written', () async {
      final server = await _Server.start();
      server.answer = (method, path, body) => switch (path) {
        '/auth/login' => (200, {'token': 't'}),
        '/me' => (200, {'user': {'id': 'u', 'name': 'Ayşe', 'email': '', 'lastWorkspaceId': 'w', 'prefs': <String, dynamic>{}}, 'workspaces': [{'id': 'w', 'name': 'Ekip'}]}),
        '/me/import' => (400, {'error': {'code': 'invalid'}}),
        _ => null,
      };
      final first = Accounts();
      await first.stayOnPhone();
      await first.signIn(server.address, 'a', 'x');
      expect([await PhoneApi.open(), first.phone, server.changes.where((entry) => entry.$2 == '/me/import').length], [null, null, 0]);
      first.session!.close();

      final second = Accounts(), refused = Completer<ApiError?>();
      second.onMoved = refused.complete;
      await second.stayOnPhone();
      await second.session!.send('POST', '/labels', {'name': 'Acil', 'color': 'rose'});
      await second.signIn(server.address, 'a', 'x');
      expect((await refused.future)?.code, 'invalid');
      expect([second.phone != null, second.bringsWork, (await PhoneApi.open())!.joining], [true, true, null]);
      second.session!.close();
      await server.stop();
    });
  });

  test('a book remembers itself', () {
    final book = Book.fresh(userId: 'u', name: 'Ben');
    expect(Book.from(jsonDecode(jsonEncode(book.toJson()))).toJson(), jsonDecode(jsonEncode(book.toJson())));
    expect(book.untouched, isTrue);
  });
}

typedef _Reply = (int, Json);

/// Notes what it was asked to change. While [away], it hangs up on everyone.
class _Server {
  _Server(this._server);
  static Future<_Server> start() async { final made = _Server(await HttpServer.bind('127.0.0.1', 0)); made._server.listen(made._serve); return made; }
  final HttpServer _server;
  final changes = <(String, String, Json)>[];
  bool away = false;
  _Reply? Function(String method, String path, Json body)? answer;
  Uri get address => Uri.parse('http://127.0.0.1:${_server.port}');
  Future<void> stop() => _server.close(force: true);
  Future<void> _serve(HttpRequest request) async {
    if (away) { (await request.response.detachSocket(writeHeaders: false)).destroy(); return; }
    final bytes = await request.fold(<int>[], (all, part) => all..addAll(part)), path = request.uri.path.substring(4);
    dynamic body;
    try { body = jsonDecode(utf8.decode(bytes)); } on FormatException { body = null; }
    final input = body is Json ? body : <String, dynamic>{};
    if (request.method != 'GET') changes.add((request.method, path, input));
    final (status, data) = answer?.call(request.method, path, input) ?? (200, {'ok': true, 'seq': 5, 'cardIds': <String>[], 'items': <Json>[], 'unread': 0});
    request.response
      ..statusCode = status
      ..headers.contentType = ContentType.json
      ..write(jsonEncode(data));
    await request.response.close();
  }
}
