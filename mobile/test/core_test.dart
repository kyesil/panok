import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:panok/core/api.dart';
import 'package:panok/core/dates.dart';
import 'package:panok/core/device.dart';
import 'package:panok/core/i18n.dart';
import 'package:panok/core/models.dart';
import 'package:panok/core/recent.dart';
import 'package:panok/core/version.dart';

void main() {
  test('what someone did to a card in one go is told in one sentence', () {
    language = 'tr';
    final Json move = {'fromName': 'Plan', 'toName': 'Yapılıyor', 'also': [{'type': 'comment.added', 'data': {'excerpt': 'Malzeme geldi'}}, {'type': 'subtask.done', 'data': {'title': 'Ölç'}}]};
    expect(describeLine('card.moved', move), 'kartı taşıdı: Plan → Yapılıyor, “Malzeme geldi”, alt görevi bitirdi: Ölç');
    expect(describeOnCard('card.moved', move), ('', 'kartını taşıdı: Plan → Yapılıyor, “Malzeme geldi”, alt görevi bitirdi: Ölç'));
    expect(describeNotice('moved', {...move, 'actor': 'Kamil'}), 'Kamil kartı Yapılıyor sütununa taşıdı, yorum yazdı, alt görevi bitirdi: Ölç');
    expect(describeLine('comment.added', {'excerpt': 'Merhaba'}), '“Merhaba”');
  });

  test('the version shown is the one that ships, on the phone and on the web', () {
    expect(File('pubspec.yaml').readAsStringSync(), contains('\nversion: $appVersion+'));
    expect(File('../web/package.json').readAsStringSync(), contains('"version": "$appVersion"'));
  });

  test('a phone names itself in plain letters', () {
    expect(deviceAgent('Samsung SM-G991B', 'Android 15'), 'Panok/1 (Samsung SM-G991B; Android 15)');
    expect(deviceAgent('iPhone 15 (Pro);\n', 'iOS\u00a026.1'), 'Panok/1 (iPhone 15 Pro; iOS 26.1)');
    Api.device = deviceAgent('Çok', 'Android 15');
    expect(Api(Uri.parse('https://panok.test')).headers['user-agent'], 'Panok/1 (ok; Android 15)');
    Api.device = null;
  });

  test('every wording used in the app exists in both languages', () {
    final missing = <String>{};
    for (final file in Directory('lib').listSync(recursive: true).whereType<File>().where((file) => file.path.endsWith('.dart') && !file.path.endsWith('.g.dart'))) {
      for (final match in RegExp(r"""\bt\((?:[^()']*\? )?'([a-zA-Z0-9.]+)'(?: : '([a-zA-Z0-9.]+)')?""").allMatches(file.readAsStringSync())) {
        for (final key in [match[1], match[2]]) { if (key != null && !hasText(key)) missing.add('$key (${file.path})'); }
      }
    }
    expect(missing, isEmpty);
    for (final key in ['remNone', 'remAt', 'rem15', 'rem60', 'rem180', 'rem1440', 'rem2880', 'stOpen', 'stDone', 'stCancelled', 'stAll', 'dueToday', 'dueWeek', 'dueAny', 'dueNone', 'soPosition', 'soActivity', 'soDue', 'soMoved', 'soCreated', 'soTitle', 'kindNormal', 'kindDone', 'kindCancelled', 'toTop', 'moveUp', 'moveDown', 'toBottom', 'takePhoto', 'fromGallery', 'chooseFile', 'errors.conflict', 'errors.offline', 'errors.server_error', 'askExamples.0', 'askExamples.4', 'orgKind.municipality']) {
      expect(hasText(key), isTrue, reason: key);
    }
  });

  test('server addresses: https everywhere, http only on the local network', () {
    expect('${parseServer('panok.firma.example')}', 'https://panok.firma.example');
    expect('${parseServer(' https://Panok.Firma.example/ui/ ')}', 'https://panok.firma.example');
    expect('${parseServer('192.168.1.20:4321')}', 'http://192.168.1.20:4321');
    expect('${parseServer('10.0.2.2:4321')}', 'http://10.0.2.2:4321');
    for (final bad in ['', 'http://panok.firma.example', 'http://10.evil.example', 'http://192.168.evil.example', 'ftp://panok.firma.example', 'https://a:b@panok.firma.example', 'iki kelime']) {
      expect(parseServer(bad), isNull, reason: bad);
    }
  });

  test('reads both date shapes the server sends', () {
    final expected = DateTime.utc(2026, 12, 29, 6);
    for (final value in ['2026-12-29 06:00:00+00', '2026-12-29T06:00:00.000Z', '2026-12-29 09:00:00+03']) {
      expect(parseDate(value).toUtc(), expected, reason: value);
    }
  });

  test('a job with only a day is late when the day is over, one with a time when it passes', () {
    final now = DateTime.now();
    CardData card(DateTime due, bool time) => CardData({'dueAt': due.toUtc().toIso8601String(), 'dueHasTime': time});
    expect(isLate(card(DateTime(now.year, now.month, now.day), false)), isFalse);
    expect(isLate(card(DateTime(now.year, now.month, now.day - 1, 23), false)), isTrue);
    expect(isLate(card(now.subtract(const Duration(minutes: 2)), true)), isTrue);
    expect(isLate(card(now.add(const Duration(minutes: 2)), true)), isFalse);
  });

  test('new ids are valid and differ', () {
    final ids = {for (var i = 0; i < 200; i++) newId()};
    expect(ids.length, 200);
    expect(ids.every(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$').hasMatch), isTrue);
  });

  test('searches are remembered newest first, once each, and can be forgotten', () {
    var prefs = <String, dynamic>{};
    void go(String text, String id) => prefs = {...prefs, ...rememberSearch(prefs, 'w', text, (kind: 'card', id: id))};
    go(' ölçüm ', '1'); go('teklif', '2'); go('Teklif', '1'); go('a', '3');
    expect(searchedWords(prefs, 'w'), ['Teklif', 'ölçüm']);
    expect([for (final item in foundBefore(prefs, 'w')) item.id], ['3', '1', '2']);
    expect(searchedWords(prefs, 'other'), isEmpty);
    expect(forgetSearches('w').values, everyElement(isNull));
  });

  test('Turkish letters: search and initials', () {
    language = 'tr';
    expect(fold('ÇINARKÖY İlçesi'), 'cinarkoy ilcesi');
    expect(initials('ismail ışık'), 'İI');
    expect(t('moved', 'Sunum', 'Bitti'), contains('Bitti'));
  });
}
