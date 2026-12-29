import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:panok/core/models.dart';
import 'package:panok/core/session.dart';

/// A small stand-in server: enough to see what is sent and what stays on screen when it refuses.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late HttpServer server;
  late Session session;
  late Directory folder;
  final asked = <String>[];
  var refuse = false;
  Json card(String id, String column) => {'id': id, 'title': id, 'columnId': column, 'boardId': 'b', 'assigneeIds': <String>[], 'labelIds': <String>[]};
  const board = '/w/w/cards?boardIds=b&status=all&sort=position&limit=1000';

  setUp(() async {
    HttpOverrides.global = null;
    folder = await Directory.systemTemp.createTemp('panok');
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('plugins.flutter.io/path_provider'), (_) async => folder.path);
    asked.clear();
    refuse = false;
    server = await HttpServer.bind('127.0.0.1', 0);
    server.listen((request) async {
      final body = await utf8.decoder.bind(request).join();
      if (request.method != 'GET') asked.add('${request.method} ${request.uri.path} $body');
      final response = request.response..headers.contentType = ContentType.json;
      if (refuse) { response.statusCode = 409; response.write(jsonEncode({'error': {'code': 'conflict', 'message': 'x', 'details': {'description': 'onlarınki'}}})); }
      else if (request.uri.path == '/api/w/w/cards') { response.write(jsonEncode({'cards': [card('1', 'x'), card('2', 'x'), card('3', 'x'), card('4', 'y')], 'total': 4})); }
      else if (request.uri.path == '/api/me/notifications') { response.write(jsonEncode({'items': [{'id': 'n', 'cardId': '1', 'readAt': null, 'createdAt': '2026-01-01T00:00:00.000Z'}], 'unread': 3})); }
      else { response.write('{"ok":true,"seq":1,"cardIds":[]}'); }
      await response.close();
    });
    session = Session(Account(server: Uri.parse('http://127.0.0.1:${server.port}'), userId: 'u', name: 'A', email: 'a@panok.test', token: 't'), onSignedOut: () {})..workspaceId = 'w';
    await session.resource(board).refresh();
  });
  tearDown(() async { session.close(); await server.close(force: true); });
  List<String> shown() => [for (final item in session.resource(board).data['cards'] as List) '${item['id']}${item['columnId']}'];

  test('a move shows at once and can be taken back exactly', () {
    final restore = session.placeCard('3', {'columnId': 'y'}, '4');
    expect(shown(), ['1x', '2x', '3y', '4y']);
    restore();
    expect(shown(), ['1x', '2x', '3x', '4y']);
    session.placeCard('3', const {}, '1')();
    expect(shown(), ['1x', '2x', '3x', '4y']);
    expect(session.orderOf('x'), ['1', '2', '3']);
  });

  test('a refused change brings back what was there, and says what the server has', () async {
    refuse = true;
    final restore = session.patchCard('1', {'title': 'yeni'});
    expect(session.resource(board).data['cards'][0]['title'], 'yeni');
    await expectLater(session.send('PATCH', '/cards/1', {'title': 'yeni'}), throwsA(predicate((dynamic error) => error.code == 'conflict' && error.details['description'] == 'onlarınki')));
    restore();
    expect(session.resource(board).data['cards'][0]['title'], '1');
  });

  test('notifications count down, and come back unread when saving failed', () async {
    final notes = session.resource('/me/notifications');
    await notes.refresh();
    refuse = true;
    session.markRead(cardId: '1');
    expect(session.unread, 2);
    await Future<void>.delayed(const Duration(milliseconds: 200));
    expect(session.unread, 3);
    expect(notes.data['items'][0]['readAt'], isNull);
  });
}
