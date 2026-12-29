import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:panok/core/api.dart';
import 'package:panok/core/book.dart';
import 'package:panok/core/i18n.dart';
import 'package:panok/core/models.dart';

/// Does the same things to a book on the phone and to a real server, and compares every answer.
/// Needs one running, and someone's session on it:
///
///   PANOK_TEST_SERVER=http://localhost:4321 PANOK_TEST_TOKEN=... flutter test test/server_test.dart
void main() {
  final address = Platform.environment['PANOK_TEST_SERVER'], token = Platform.environment['PANOK_TEST_TOKEN'];
  test('the phone answers like the server', skip: address == null ? 'no server given' : false, () async {
    HttpOverrides.global = null;
    language = 'tr';
    final api = Api(Uri.parse(address!), token), me = (await api.get('/me'))['user'] as Json;
    final book = Book.fresh(userId: me['id'], name: me['name']), at = '/w/${book.id}';
    await api.call('POST', '/me/import', body: book.export());
    final differences = <String>[], board = book.workspace['boards'][0] as Json, columns = [for (final column in board['columns'] as List) column['id'] as String];

    // Clocks, counters and addresses differ; what people see must not.
    Object? plain(Object? value) => switch (value) {
      Map() => {for (final MapEntry(:key, :value) in value.entries) if (!const {'version', 'seq', 'role', 'position', 'createdBy', 'remindedFor', 'email', 'ai', 'remindAt', 'locale', 'commentId', 'archivedCount'}.contains(key) && !(key == 'id' && value is int)) key: key.toString().endsWith('At') && value != null && key != 'dueAt' && key != 'startAt' ? 'time' : (key == 'dueAt' || key == 'startAt') && value != null ? parseDate(value).toUtc().toIso8601String() : const {'watcherIds', 'assigneeIds', 'labelIds'}.contains(key) ? ([...value as List]..sort()) : plain(value)},
      List() => [for (final item in value) plain(item)],
      _ => value,
    };
    Object? missing(Object? mine, Object? theirs, [String path = '']) {
      // The server may say more than the phone does, never something else.
      if (mine is Map && theirs is Map) { for (final key in mine.keys) { final found = theirs.containsKey(key) ? missing(mine[key], theirs[key], '$path.$key') : '$path.$key: only on the phone (${mine[key]})'; if (found != null) return found; } return null; }
      if (mine is List && theirs is List) {
        if (mine.length != theirs.length) return '$path: ${mine.length} on the phone, ${theirs.length} on the server\n${jsonEncode(mine)}\n${jsonEncode(theirs)}';
        for (var i = 0; i < mine.length; i++) { final found = missing(mine[i], theirs[i], '$path[$i]'); if (found != null) return found; }
        return null;
      }
      return mine == theirs ? null : '$path: "$mine" on the phone, "$theirs" on the server';
    }
    final a = newId(), b = newId(), c = newId(), second = newId(), label = newId(), org = newId(), person = newId(), sub = newId(), sub2 = newId(), note = newId(), extra = newId();
    final now = DateTime.fromMillisecondsSinceEpoch(DateTime.now().millisecondsSinceEpoch), tomorrow = now.add(const Duration(days: 1)), late = now.subtract(const Duration(days: 2));
    Future<void> same(String after) async {
      final base = '$at/cards?';
      for (final path in [
        at, '$at/home', '${base}status=all&sort=position&limit=1000', '${base}boardIds=${board['id']}&status=all&sort=position&limit=1000', '${base}status=open&sort=due', '${base}status=done&sort=moved', '${base}status=cancelled', '${base}status=all&sort=title', '${base}status=all&sort=created', '${base}archived=true&status=all',
        '${base}due=overdue&sort=due', '${base}due=today&status=all', '${base}due=week&status=all&sort=due', '${base}due=none&status=all&sort=title', '${base}assigneeIds=${me['id']}&status=all&sort=title', '${base}assigneeIds=none&status=all&sort=title', '${base}labelIds=$label&status=all&sort=title', '${base}organizationIds=$org&status=all&sort=title',
        '${base}q=olcum&status=all', '${base}q=CINARKOY&status=all', '${base}q=%232&status=all', '${base}q=acil&status=all&sort=title', '${base}dueFrom=${late.toUtc().toIso8601String()}&dueTo=${tomorrow.add(const Duration(days: 1)).toUtc().toIso8601String()}&status=all&sort=due',
        for (final card in book.cards) '$at/cards/${card['id']}',
      ]) {
        // The order made by hand only means something within a column.
        Object? columnwise(dynamic answer) => !path.contains('sort=position') ? answer : {...answer as Map, 'cards': [for (final column in {for (final card in answer['cards'] as List) card['columnId'] as String}.toList()..sort()) ...(answer['cards'] as List).where((card) => card['columnId'] == column)]};
        dynamic real;
        try { real = await api.get(path); } on ApiError catch (error) {
          try { book.call('GET', path); differences.add('After $after, $path: the server says ${error.code}'); } on ApiError {/* The phone refuses as well. */}
          continue;
        }
        final mine = plain(columnwise(book.call('GET', path))), theirs = plain(columnwise(real)), found = missing(mine, theirs);
        if (found != null) differences.add('After $after, $path$found');
      }
    }
    Future<void> both(String method, String path, [Json? body]) async {
      dynamic mine, theirs;
      try { mine = book.call(method, '$at$path', body); } on ApiError catch (error) { mine = {'refused': error.code}; }
      try { theirs = await api.call(method, '$at$path', body: body); } on ApiError catch (error) { theirs = {'refused': error.code}; }
      final found = missing(plain(mine), plain(theirs));
      if (found != null) differences.add('$method $path $body$found');
      await same('$method $path $body');
      // Newest first is only certain when two things did not happen in the same moment.
      await Future<void>.delayed(const Duration(milliseconds: 5));
    }

    await both('POST', '/labels', {'id': label, 'name': 'Acil', 'color': 'rose'});
    await both('POST', '/organizations', {'id': org, 'name': 'Çınarköy Belediyesi', 'kind': 'municipality', 'phone': '0332'});
    await both('POST', '/organizations/$org/contacts', {'id': person, 'name': 'Hakan', 'title': 'Müdür'});
    await both('POST', '/cards', {'id': a, 'title': 'Ölçüm yap', 'boardId': board['id'], 'assigneeIds': [me['id']], 'organizationId': org, 'contactId': person});
    await both('POST', '/cards', {'id': b, 'title': 'Teklif gönder', 'columnId': columns[0], 'dueAt': tomorrow.toUtc().toIso8601String(), 'dueHasTime': true, 'remindMinutes': 60});
    await both('POST', '/cards', {'id': c, 'title': 'Ararım', 'columnId': columns[1], 'dueAt': late.toUtc().toIso8601String()});
    await both('POST', '/cards', {'id': c, 'title': 'Ararım', 'columnId': columns[1]});
    await both('PATCH', '/cards/$a', {'title': 'Ölçüm al'});
    await both('PATCH', '/cards/$a', {'description': 'Kuzey cephe', 'descriptionWas': ''});
    await both('PATCH', '/cards/$a', {'addLabels': [label]});
    await both('PATCH', '/cards/$a', {'dueAt': DateTime(tomorrow.year, tomorrow.month, tomorrow.day - 1, 9).toUtc().toIso8601String(), 'dueHasTime': false, 'remindMinutes': 0});
    await both('PATCH', '/cards/$a', {'dueAt': null, 'dueHasTime': false, 'remindMinutes': null});
    await both('PATCH', '/cards/$b', {'assign': [me['id']], 'unassign': <String>[]});
    await both('PATCH', '/cards/$b', {'assign': <String>[], 'unassign': [me['id']]});
    await both('PATCH', '/cards/$b', {'watching': false});
    await both('PATCH', '/cards/$b', {'organizationId': org});
    await both('PATCH', '/cards/$b', {'contactId': person});
    await both('PATCH', '/cards/$b', {'organizationId': null});
    await both('POST', '/cards/$a/subtasks', {'id': sub, 'title': 'Fotoğraf'});
    await both('POST', '/cards/$a/subtasks', {'id': sub2, 'title': 'Rapor'});
    await both('PATCH', '/cards/$a/subtasks/$sub', {'done': true});
    await both('PATCH', '/cards/$a/subtasks/$sub', {'done': false});
    await both('PATCH', '/cards/$a/subtasks/$sub', {'title': 'Fotoğraf çek'});
    await both('DELETE', '/cards/$a/subtasks/$sub2');
    await both('POST', '/cards/$a/comments', {'id': note, 'body': 'Hakan Bey   aradı,\nyarın gidilecek'});
    await both('PATCH', '/cards/$a/comments/$note', {'body': 'Hakan Bey aradı'});
    await both('DELETE', '/cards/$a/comments/$note');
    await both('POST', '/cards/$b/move', {'columnId': columns[0], 'beforeId': a, 'fromColumnId': columns[0]});
    await both('POST', '/cards/$b/move', {'columnId': columns[2], 'beforeId': null, 'fromColumnId': columns[0]});
    await both('POST', '/cards/$a/move', {'columnId': columns[2], 'beforeId': b});
    await both('POST', '/cards/$a/move', {'columnId': columns[3], 'beforeId': null});
    await both('POST', '/cards/$a/move', {'columnId': columns[1], 'beforeId': c});
    await both('POST', '/cards/$c/move', {'columnId': columns[4], 'beforeId': null});
    await both('POST', '/boards', {'id': second, 'columnIds': [for (var i = 0; i < 5; i++) newId()], 'name': 'Saha', 'color': 'sky', 'locale': 'tr'});
    await both('PATCH', '/boards/$second', {'name': 'Saha işleri', 'color': 'rose'});
    await both('POST', '/boards/$second/columns', {'id': extra, 'name': 'Kontrol'});
    await both('PATCH', '/boards/$second/columns/$extra', {'beforeId': (book.workspace['boards'][1]['columns'] as List).first['id']});
    await both('PATCH', '/boards/$second/columns/$extra', {'name': 'Denetim'});
    await both('POST', '/cards/$b/move', {'columnId': extra, 'beforeId': null});
    await both('PATCH', '/boards/$second/columns/$extra', {'kind': 'done'});
    await both('DELETE', '/boards/$second/columns/$extra');
    await both('DELETE', '/boards/$second/columns/$extra?moveTo=${(book.workspace['boards'][1]['columns'] as List)[1]['id']}');
    await both('PATCH', '/boards/$second', {'archived': true});
    await both('PATCH', '/boards/$second', {'archived': false});
    await both('PATCH', '/cards/$a', {'archived': true});
    await both('DELETE', '/cards/$b');
    await both('DELETE', '/cards/$a');
    await both('PATCH', '/organizations/$org', {'name': 'Çınarköy Bld.', 'notes': 'Not'});
    await both('PATCH', '/contacts/$person', {'name': 'Hakan', 'phone': '0533'});
    await both('DELETE', '/contacts/$person');
    await both('PATCH', '/cards/$c', {'organizationId': org});
    await both('DELETE', '/organizations/$org');
    await both('PATCH', '', {'name': 'Benim'});
    api.close();
    expect(differences.take(12).join('\n'), isEmpty);
  }, timeout: const Timeout(Duration(minutes: 4)));
}
