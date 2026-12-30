import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:panok/core/dates.dart';
import 'package:panok/core/api.dart';
import 'package:panok/core/book.dart';
import 'package:panok/core/i18n.dart';
import 'package:panok/core/models.dart';
import 'package:panok/core/session.dart';
import 'package:panok/core/theme.dart';
import 'package:panok/ui/range.dart';
import 'package:panok/ui/boards.dart';
import 'package:panok/ui/card.dart';
import 'package:panok/ui/common.dart';
import 'package:panok/ui/events.dart';
import 'package:panok/ui/home.dart';
import 'package:panok/ui/inbox.dart';
import 'package:panok/ui/organizations.dart';
import 'package:panok/ui/profile.dart';
import 'package:panok/ui/search.dart';
import 'package:panok/ui/settings.dart';
import 'package:panok/ui/shell.dart';
import 'package:panok/ui/status.dart';
import 'package:panok/ui/text.dart';

/// Draws the store pictures: the app's own screens with an invented team. Skipped unless asked for:
///   PANOK_STORE_PICTURES=../store/shots flutter test test/store_test.dart
final _folder = Platform.environment['PANOK_STORE_PICTURES'];
const _sizes = {'play': Size(1080, 1920), 'appstore': Size(1206, 2622), 'ipad': Size(2064, 2752)};

class _SampleApi extends Api {
  _SampleApi(this.book) : super(Uri.parse('https://panok.ewaverim.com'));
  final Book book;
  @override
  bool fromServer(Object? answer) => false;
  @override
  Future<dynamic> call(String method, String path, {Object? body, Duration timeout = Duration.zero}) async {
    final at = Uri.parse(path);
    // What only a server works out.
    if (method == 'GET' && at.path.endsWith('/summary')) {
      final period = at.queryParameters['period'];
      final cards = [for (final card in book.cards.take(10)) {'text': card['title'], 'note': 'Saha ve ziyaretler · Yapılıyor · Ayşe Yılmaz', 'cardId': card['id']}];
      return {
        'title': period == 'week' ? 'Haftalık özet' : 'Günlük özet', 'about': 'Mert Kaya', 'range': '29 Ara 18:00 – 30 Ara 18:00', 'quiet': false, 'markdown': '# Özet', 'file': 'panok-ozet.md',
        'numbers': [for (final (i, label) in ['Biten', 'Yeni', 'Yorum', 'Açık', 'Geciken'].indexed) {'label': label, 'value': 12 - i}],
        'lists': [{'key': 'finished', 'title': 'Biten işler', 'total': 10, 'items': cards}, {'key': 'people', 'title': 'Kişiler', 'total': 1, 'items': [{'text': 'Ayşe Yılmaz', 'note': '3 biten · 5 yorum · 14 işlem'}]}],
      };
    }
    if (method == 'PUT' && at.path.endsWith('/summaries')) { wishes..removeWhere((wish) => wish['period'] == (body! as Json)['period'])..addAll([if ((body as Json)['via'] != null) body]); return const {'ok': true}; }
    if (at.path.endsWith('/summaries')) return [...wishes];
    final answer = await book.call(method, path, body);
    return path == '/me' && method == 'GET' ? {...answer as Json, 'server': {'mail': true, 'push': true}} : answer;
  }
  final wishes = <Json>[{'about': 'me', 'period': 'week', 'via': 'mail'}];
}

typedef _Sample = ({String title, int board, int column, List<String> who, List<int> labels, int? org, int? due, int? hour, int hours, String text, List<(String, bool)> subtasks, List<(String, String)> comments});
_Sample _s(String title, int board, int column, int hours, {List<String> who = const [], List<int> labels = const [], int? org, int? due, int? hour, String text = '', List<(String, bool)> subtasks = const [], List<(String, String)> comments = const []}) =>
    (title: title, board: board, column: column, who: who, labels: labels, org: org, due: due, hour: hour, hours: hours, text: text, subtasks: subtasks, comments: comments);

({Book book, String card}) _sample() {
  final tr = turkish;
  final people = tr ? {'me': 'Mert Kaya', 'b': 'Ayşe Yılmaz', 'c': 'Zeynep Demir'} : {'me': 'Adam Reed', 'b': 'Emma Clark', 'c': 'Olivia Hayes'};
  final ids = {for (final key in people.keys) key: newId()};
  final book = Book.from(jsonDecode(jsonEncode(Book.fresh(userId: ids['me']!, name: people['me']!).toJson()))), at = '/w/${book.id}';
  book.me['email'] = 'ekip@panok.test';
  book.workspace['name'] = tr ? 'Saha ekibi' : 'Field team';
  (book.workspace['members'] as List).addAll(<Json>[for (final key in ['b', 'c']) {'id': ids[key], 'name': people[key], 'email': '', 'role': 'member'}]);
  void being(String who) => book.me..['id'] = ids[who]..['name'] = people[who];
  final boards = [(book.workspace['boards'] as List).first['id'] as String];
  book.call('PATCH', '$at/boards/${boards.first}', {'name': tr ? 'Saha ve ziyaretler' : 'Site visits'});
  for (final (name, color) in tr ? [('Teklif ve sunum', 'apricot'), ('Yazılım', 'sky')] : [('Offers', 'apricot'), ('Software', 'sky')]) { boards.add(book.call('POST', '$at/boards', {'name': name, 'color': color})['id']); }
  final labels = [for (final (name, color) in tr ? [('Ziyaret', 'lagoon'), ('Sunum', 'apricot'), ('Ölçüm', 'sand'), ('Acil', 'rose')] : [('Visit', 'lagoon'), ('Pitch', 'apricot'), ('Survey', 'sand'), ('Urgent', 'rose')]) book.call('POST', '$at/labels', {'name': name, 'color': color})['id'] as String];
  // Invented institutions; the phone numbers are in the ranges kept for fiction.
  final orgs = [for (final (name, kind, address, person, title, phone) in tr ? [
    ('Yeşilova Belediyesi', 'municipality', 'Cumhuriyet Mah. Atatürk Cad. No: 1', 'Hakan Aydın', 'Fen İşleri Müdürü', '+90 555 000 00 11'),
    ('Çınarköy Belediyesi', 'municipality', 'İstiklal Mah. Belediye Meydanı', 'Selin Koç', 'Park ve Bahçeler', '+90 555 000 00 12'),
    ('Deniz Enerji A.Ş.', 'company', 'Organize Sanayi 4. Cad. No: 18', 'Burak Şen', 'Tesis Yöneticisi', '+90 555 000 00 13'),
  ] : [
    ('Greenfield Council', 'municipality', '1 Market Street', 'Henry Cole', 'Head of Works', '+1 202 555 0111'),
    ('Maple Creek Town Hall', 'municipality', '20 Station Road', 'Sarah Moss', 'Parks and Gardens', '+1 202 555 0112'),
    ('Harbor Energy', 'company', '18 Dock Road', 'Ben Shaw', 'Plant Manager', '+1 202 555 0113'),
  ]) () {
    final id = book.call('POST', '$at/organizations', {'name': name, 'kind': kind, 'address': address, 'phone': phone})['id'] as String;
    return (id, book.call('POST', '$at/organizations/$id/contacts', {'name': person, 'title': title, 'phone': phone})['id'] as String);
  }()];

  final samples = tr ? [
    _s('Yeşilova Belediyesi saha ölçümü', 0, 2, 1, who: ['me'], labels: [2], org: 0, due: 0, hour: 14, text: 'Park alanındaki 12 noktada ölçüm yapılacak. Eski çizimler ofisteki mavi dosyada.',
      subtasks: [('Ekipmanı araca yükle', true), ('Kuzey tarafı ölç', true), ('Güney tarafı ölç', false), ('Fotoğrafları yükle', false)], comments: [('b', 'Kapı kodunu aldım, saat ikide bekliyorlar.'), ('me', 'Kuzey tarafı bitti, güneye geçiyorum.')]),
    _s('Çınarköy ile ilk görüşme', 0, 0, 20, who: ['me', 'b'], labels: [0], org: 1, due: 0, hour: 16),
    _s('Hakan Bey\'i bilgilendir', 0, 0, 3, who: ['me'], org: 0, due: 1),
    _s('Sayaç fotoğraflarını çek', 0, 0, 40, who: ['c'], org: 1, due: 3),
    _s('Kış bakım turu planı', 0, 0, 60, labels: [2]),
    _s('Deniz Enerji tesis keşfi', 0, 1, 30, who: ['b'], labels: [0, 2], org: 2, due: 2, hour: 10),
    _s('Pompa istasyonu fotoğrafları', 0, 2, 5, who: ['c'], org: 1, due: 1),
    _s('Yer teslim tutanağı', 0, 3, 26, who: ['b'], org: 1),
    _s('Sulama otomasyonu sunumu', 1, 2, 2, who: ['c'], labels: [1], org: 1, due: 1, subtasks: [('Maliyet tablosu', true), ('Görseller', false)], comments: [('c', 'İlk taslak hazır.')]),
    _s('Deniz Enerji fiyat teklifi', 1, 1, 90, who: ['b'], labels: [3], org: 2, due: -1),
    _s('Ölçümleri haritada göster', 2, 2, 4, who: ['c'], due: 5),
  ] : [
    _s('Greenfield park survey', 0, 2, 1, who: ['me'], labels: [2], org: 0, due: 0, hour: 14, text: 'Measure 12 points in the park. The old drawings are in the blue folder at the office.',
      subtasks: [('Load the equipment', true), ('Measure the north side', true), ('Measure the south side', false), ('Upload the photos', false)], comments: [('b', 'Got the gate code, they expect you at two.'), ('me', 'North side done, moving to the south.')]),
    _s('First meeting in Maple Creek', 0, 0, 20, who: ['me', 'b'], labels: [0], org: 1, due: 0, hour: 16),
    _s('Update Henry on the schedule', 0, 0, 3, who: ['me'], org: 0, due: 1),
    _s('Take photos of the meters', 0, 0, 40, who: ['c'], org: 1, due: 3),
    _s('Winter maintenance plan', 0, 0, 60, labels: [2]),
    _s('Harbor Energy plant visit', 0, 1, 30, who: ['b'], labels: [0, 2], org: 2, due: 2, hour: 10),
    _s('Pump station photos', 0, 2, 5, who: ['c'], org: 1, due: 1),
    _s('Site handover report', 0, 3, 26, who: ['b'], org: 1),
    _s('Irrigation control pitch', 1, 2, 2, who: ['c'], labels: [1], org: 1, due: 1, subtasks: [('Cost table', true), ('Pictures', false)], comments: [('c', 'The first draft is ready.')]),
    _s('Harbor Energy quote', 1, 1, 90, who: ['b'], labels: [3], org: 2, due: -1),
    _s('Show surveys on the map', 2, 2, 4, who: ['c'], due: 5),
  ];
  String? first;
  for (final one in [...samples]..sort((a, b) => b.hours - a.hours)) {
    being('me');
    final day = DateTime.now().add(Duration(days: one.due ?? 0));
    final id = book.call('POST', '$at/cards', {
      'title': one.title, 'boardId': boards[one.board], 'description': one.text, 'labelIds': [for (final label in one.labels) labels[label]], 'assigneeIds': [for (final who in one.who) ids[who]],
      'organizationId': one.org == null ? null : orgs[one.org!].$1, 'contactId': one.org == null ? null : orgs[one.org!].$2,
      if (one.due != null) 'dueAt': DateTime(day.year, day.month, day.day, one.hour ?? 9).toUtc().toIso8601String(), 'dueHasTime': one.hour != null,
    })['id'] as String;
    being(one.who.firstOrNull ?? 'me');
    final board = (book.workspace['boards'] as List).firstWhere((board) => board['id'] == boards[one.board]);
    for (final (title, done) in one.subtasks) {
      final subtask = book.call('POST', '$at/cards/$id/subtasks', {'title': title})['id'];
      if (done) book.call('PATCH', '$at/cards/$id/subtasks/$subtask', {'done': true});
    }
    for (final (who, text) in one.comments) { being(who); book.call('POST', '$at/cards/$id/comments', {'body': text}); }
    being(one.who.firstOrNull ?? 'me');
    if (one.column > 0) book.call('POST', '$at/cards/$id/move', {'columnId': board['columns'][one.column]['id'], 'beforeId': null});
    // Spread over the past days.
    final card = book.cards.firstWhere((card) => card['id'] == id);
    String back(Object? date, [int minutes = 0]) => parseDate(date! as String).subtract(Duration(minutes: one.hours * 60 + minutes)).toUtc().toIso8601String();
    for (final (i, entry) in [...(card['activity'] as List), ...book.recent.where((entry) => entry['cardId'] == id)].indexed) { entry['createdAt'] = back(entry['createdAt'], i % 12); }
    for (final (i, entry) in (card['comments'] as List).indexed) { entry['createdAt'] = back(entry['createdAt'], i * 25); }
    card..['lastActivityAt'] = back(card['lastActivityAt'])..['lastMovedAt'] = back(card['lastMovedAt'])..['createdAt'] = back(card['createdAt'], 1440);
    if (one == samples.first) first = id;
  }
  being('me');
  return (book: book, card: first!);
}

Future<void> _fonts() async {
  for (final family in (jsonDecode(await rootBundle.loadString('FontManifest.json')) as List).cast<Json>()) {
    final loader = FontLoader(family['family']);
    for (final font in family['fonts'] as List) { loader.addFont(rootBundle.load(font['asset'])); }
    await loader.load();
  }
  // The arrow in "Plan → Done" comes from the phone's own font; tests have none.
  final other = File('C:/Windows/Fonts/segoeui.ttf');
  if (other.existsSync()) await (FontLoader('Other')..addFont(other.readAsBytes().then(ByteData.sublistView))).load();
}

ThemeData _theme(Brightness brightness) { final theme = buildTheme(brightness); return theme.copyWith(textTheme: theme.textTheme.apply(fontFamilyFallback: ['Other'])); }

/// A caption on the dark green of the public page, with the app below it.
class _Poster extends StatelessWidget {
  const _Poster({super.key, required this.text, required this.size, required this.screen, required this.dark, required this.edge});
  final String text;
  final Size size;
  final Widget screen;
  final bool dark;
  final GlobalKey edge;
  @override
  Widget build(BuildContext context) {
    final side = size.width * .06, top = size.height * .05, inner = Size(size.width - side * 2, size.height * (size.height / size.width > 2 ? .815 : .79));
    // The app is laid out at the width of a usual phone, or of a tablet.
    final scale = inner.width / (size.width > 2000 ? 1000 : 392), logical = inner / scale;
    return RepaintBoundary(key: edge, child: Directionality(textDirection: TextDirection.ltr, child: ColoredBox(color: const Color(0xFF03301E), child: Stack(children: [
      Positioned(left: side, right: side, top: top, height: size.height - inner.height - top, child: Text(text, maxLines: 2, style: TextStyle(fontFamily: 'Mona Sans', fontWeight: FontWeight.w700, fontSize: size.width * .076, height: 1.12, letterSpacing: -size.width * .0016, color: const Color(0xFFF1F6E8)))),
      Positioned(left: side, right: side, bottom: 0, height: inner.height, child: ClipRRect(borderRadius: BorderRadius.vertical(top: Radius.circular(size.width * .05)), child: FittedBox(fit: BoxFit.fill, child: SizedBox.fromSize(size: logical, child: MediaQuery(
        data: MediaQueryData(size: logical, devicePixelRatio: scale, disableAnimations: true, padding: const EdgeInsets.only(top: 8)),
        child: MaterialApp(
          debugShowCheckedModeBanner: false, navigatorKey: navigator, theme: _theme(dark ? Brightness.dark : Brightness.light), locale: Locale(language), supportedLocales: const [Locale('tr'), Locale('en')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates, home: screen,
        ),
      ))))),
    ]))));
  }
}

Future<void> _keep(WidgetTester tester, GlobalKey edge, String name) => tester.runAsync(() async {
  final image = await (edge.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage();
  final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
  await (File('$_folder/$name')..createSync(recursive: true)).writeAsBytes(bytes!.buffer.asUint8List());
});

Future<({Book book, String card, Session now})> _start(WidgetTester tester) async {
  final folder = Directory.systemTemp.createTempSync('panok');
  tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('plugins.flutter.io/path_provider'), (_) async => folder.path);
  final (:book, :card) = _sample();
  final now = accounts.session = Session(Account(server: Uri.parse('https://panok.ewaverim.com'), userId: book.me['id'], name: book.me['name'], email: '', token: 't'), api: _SampleApi(book), onSignedOut: () {});
  await tester.runAsync(() async { await now.start(); await Future<void>.delayed(const Duration(milliseconds: 200)); });
  return (book: book, card: card, now: now);
}

Future<void> _settle(WidgetTester tester) async { for (var i = 0; i < 6; i++) { await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 40))); await tester.pump(const Duration(milliseconds: 200)); } }

Widget _app(Session now) => MaterialApp(
  navigatorKey: navigator, theme: _theme(Brightness.light), locale: Locale(language), supportedLocales: const [Locale('tr'), Locale('en')], localizationsDelegates: GlobalMaterialLocalizations.delegates,
  home: ListenableBuilder(listenable: now, builder: (_, _) => Shell(key: ValueKey(now))),
);

void main() {
  // The same screens on a phone and a tablet, upright and on the side. Anything that does not fit fails the test.
  testWidgets('every screen fits a phone and a tablet, both ways up', (tester) async {
    language = 'tr';
    await tester.runAsync(_fonts);
    addTearDown(tester.view.reset);
    final (:book, :card, :now) = await _start(tester);
    for (final size in const [Size(360, 740), Size(740, 360), Size(800, 1280), Size(1280, 800), Size(1032, 1376)]) {
      tester.view..physicalSize = size..devicePixelRatio = 1;
      tab.value = 0;
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(_app(now));
      await _settle(tester);
      expect(find.byType(NavigationRail), size.width >= 600 ? findsOneWidget : findsNothing);
      for (final at in [boardsTab, askTab, cardsTab, filesTab]) { tab.value = at; await _settle(tester); expect(tester.takeException(), isNull, reason: 'tab $at at $size'); }
      expect(tester.takeException(), isNull);
      tab.value = boardsTab;
      await _settle(tester);
      expect(find.byType(BoardCard).hitTestable().evaluate().map((item) => tester.getTopLeft(find.byWidget(item.widget)).dx).toSet().length, size.width >= 1000 ? greaterThan(2) : greaterThan(0));
      tab.value = cardsTab;
      await _settle(tester);
      await tester.tap(find.text(t('calendar')));
      await _settle(tester);
      expect(tester.takeException(), isNull, reason: 'calendar at $size');
      for (final screen in [CardScreen(card), const InboxScreen(), const EventsScreen(), const SearchScreen(), OrganizationScreen((book.workspace['organizations'] as List).first['id']), const OrganizationsScreen(), const SettingsScreen(), const ProfileScreen(start: ProfileScreen.summaries), const ProfileScreen(start: ProfileScreen.notifications)]) {
        navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => screen));
        await _settle(tester);
        expect(tester.takeException(), isNull, reason: '$screen at $size');
        navigator.currentState!.pop();
        await _settle(tester);
      }
    }
    await tester.pumpWidget(const SizedBox());
    now.close();
    accounts.session = null;
  });

  testWidgets('someone chooses what they hear of and which summary comes by itself', (tester) async {
    language = 'tr';
    await tester.runAsync(_fonts);
    addTearDown(tester.view.reset);
    final (book: _, card: _, :now) = await _start(tester);
    tester.view..physicalSize = const Size(400, 1600)..devicePixelRatio = 1;
    await tester.pumpWidget(_app(now));
    await _settle(tester);
    navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => const ProfileScreen(start: ProfileScreen.notifications)));
    await _settle(tester);
    // By e-mail only what speaks to someone directly, until they choose otherwise.
    List<bool?> row(String kind) => [for (final channel in ['channelApp', 'channelPush', 'email']) tester.widget<Checkbox>(find.byWidgetPredicate((item) => item is Checkbox && item.semanticLabel == '${t('notifyKinds.$kind')}: ${t(channel)}')).value];
    expect([row('assigned'), row('commented')], [[true, true, true], [true, true, false]]);
    await tester.tap(find.byWidgetPredicate((item) => item is Checkbox && item.semanticLabel == '${t('notifyKinds.commented')}: ${t('email')}'));
    await _settle(tester);
    expect([row('commented'), now.prefs['notify.commented.email']], [[true, true, true], true]);
    await tester.tap(find.text(t('pushMe')));
    await _settle(tester);
    expect(row('assigned'), [true, false, true]);
    navigator.currentState!.pop();
    await _settle(tester);

    navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => const ProfileScreen(start: ProfileScreen.summaries)));
    await _settle(tester);
    expect(find.text('Günlük özet: Mert Kaya'), findsOneWidget);
    expect(find.descendant(of: find.widgetWithText(ListTile, t('periodEnds.week')), matching: find.text(t('summaryMail'))), findsOneWidget);
    await tester.tap(find.text(t('periodEnds.day')));
    await _settle(tester);
    await tester.tap(find.text(t('summaryFile')));
    await _settle(tester);
    expect(find.descendant(of: find.widgetWithText(ListTile, t('periodEnds.day')), matching: find.text(t('summaryFile'))), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    now.close();
    accounts.session = null;
  });

  testWidgets('events beside the bell, searched once typing stops', (tester) async {
    language = 'tr';
    await tester.runAsync(_fonts);
    addTearDown(tester.view.reset);
    final (book: _, card: _, :now) = await _start(tester);
    tester.view..physicalSize = const Size(400, 900)..devicePixelRatio = 1;
    await tester.pumpWidget(_app(now));
    await _settle(tester);
    await tester.tap(find.byTooltip(t('events')).first);
    await _settle(tester);
    int rows() => find.byType(ActivityRow, skipOffstage: true).evaluate().length;
    final before = rows();
    expect(before, greaterThan(3));
    await tester.enterText(find.byType(TextField).last, 'kapı kodunu');
    await tester.pump(const Duration(milliseconds: 100));
    expect(rows(), before);
    await _settle(tester);
    expect(rows(), 1);
    await tester.tap(find.text(t('clearAll')));
    await _settle(tester);
    expect(rows(), before);
    await tester.tap(find.text(t('eventKind')));
    await _settle(tester);
    await tester.tap(find.text(t('eventKinds.comment')));
    await _settle(tester);
    expect(find.byType(InputChip).evaluate().map((item) => (item.widget as InputChip).selected), contains(true));
    navigator.currentState!.pop();
    await _settle(tester);
    await tester.tap(find.text(t('clearAll')));
    await _settle(tester);
    // The month is there at once, with the usual ranges above it.
    await tester.tap(find.text(t('dateRange')));
    await _settle(tester);
    final today = DateTime.now(), before30 = DateTime(today.year, today.month - 1, 10), after30 = DateTime(today.year, today.month - 1, 14);
    expect([find.text(monthYear(today)).evaluate().length, find.widgetWithText(ChoiceChip, t('lastWeek')).evaluate().length], [1, 1]);
    await tester.tap(find.byTooltip(t('prevMonth')));
    await tester.pump();
    // Touched the wrong way round, it is still a range.
    for (final day in [after30, before30]) { expect(find.byType(RangePicker), findsOneWidget); await tester.tap(find.descendant(of: find.byType(RangePicker), matching: find.text('${day.day}'))); await _settle(tester); }
    expect(find.byType(RangePicker), findsNothing);
    expect(find.text('${shortDate(before30)} – ${shortDate(after30)}'), findsOneWidget);
    await tester.tap(find.text('${shortDate(before30)} – ${shortDate(after30)}'));
    await _settle(tester);
    expect(find.text(monthYear(before30)), findsOneWidget);
    await tester.tap(find.widgetWithText(ChoiceChip, t('today')));
    await _settle(tester);
    expect([find.byType(RangePicker).evaluate().length, find.widgetWithText(InputChip, t('today')).evaluate().length], [0, 1]);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    now.close();
    accounts.session = null;
  });

  testWidgets('settings end with what Panok is; on iOS without the ways to give money', (tester) async {
    language = 'tr';
    await tester.runAsync(_fonts);
    for (final (platform, shown) in [(TargetPlatform.android, findsOneWidget), (TargetPlatform.iOS, findsNothing)]) {
      // From nothing, or the theme would only be on its way to the other phone.
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(MaterialApp(theme: _theme(Brightness.light).copyWith(platform: platform), home: const Scaffold(body: SingleChildScrollView(child: About()))));
      expect(find.text('panok.yesil.dev'), findsOneWidget);
      expect(find.text(t('support')), shown);
      expect(find.text('Google Play'), shown);
      expect(tester.takeException(), isNull);
    }
  });

  testWidgets('a line keeps its actions behind three dots', (tester) async {
    language = 'tr';
    await tester.runAsync(_fonts);
    addTearDown(tester.view.reset);
    final (:book, card: _, :now) = await _start(tester);
    tester.view..physicalSize = const Size(392, 850)..devicePixelRatio = 1;
    tab.value = cardsTab;
    await tester.pumpWidget(_app(now));
    await _settle(tester);
    CardData named(String title) => CardData(book.cards.firstWhere((card) => card['title'] == title));
    const called = 'Hakan Bey\'i bilgilendir', bare = 'Kış bakım turu planı';
    // Nothing to add, nothing below: the line ends with what happened last.
    expect(find.descendant(of: find.widgetWithText(CardRow, bare), matching: find.byType(Counts)), findsNothing);
    await tester.tap(find.byTooltip('${t('more')}: $called'));
    await _settle(tester);
    // Every column of the board is in it, and nothing to go through first.
    for (final column in ws.board(named(called).boardId)!.columns) { expect(find.widgetWithText(ListTile, column.name), findsOneWidget, reason: column.name); }
    expect(find.text(t('changeStatus')), findsNothing);
    // The link goes to the phone's own share sheet, under the name of the card.
    final shared = <Object?>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('dev.fluttercommunity.plus/share'), (call) async { shared.add((call.arguments as Map)['text']); return ''; });
    await tester.tap(find.widgetWithText(ListTile, t('shareLink')));
    await _settle(tester);
    expect(shared, ['$called\nhttps://panok.ewaverim.com/ui/w/${book.id}/c/${named(called).id}']);
    await tester.tap(find.byTooltip('${t('more')}: $called'));
    await _settle(tester);
    for (final key in ['call', 'directions', 'archive']) { expect(find.widgetWithText(ListTile, t(key)), findsOneWidget, reason: key); }
    final watched = named(called).watcherIds.contains(now.userId);
    await tester.tap(find.text(t(watched ? 'unfollow' : 'follow')));
    await _settle(tester);
    expect(named(called).watcherIds.contains(now.userId), !watched);
    await tester.tap(find.byTooltip('${t('more')}: $called'));
    await _settle(tester);
    await tester.tap(find.widgetWithText(ListTile, t('archive')));
    await _settle(tester);
    expect(named(called).archived, isTrue);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    now.close();
    accounts.session = null;
  });

  testWidgets('a card changes status only after a question, with room for a comment', (tester) async {
    language = 'tr';
    await tester.runAsync(_fonts);
    addTearDown(tester.view.reset);
    final (:book, card: _, :now) = await _start(tester);
    tester.view..physicalSize = const Size(392, 850)..devicePixelRatio = 1;
    tab.value = cardsTab;
    await tester.pumpWidget(_app(now));
    await _settle(tester);
    const title = 'Hakan Bey\'i bilgilendir';
    CardData card() => CardData(book.cards.firstWhere((card) => card['title'] == title));
    String? kind() => ws.column(card().columnId)?.kind;
    Future<void> choose(String name) async {
      await tester.tap(find.byTooltip('${t('more')}: $title'));
      await _settle(tester);
      await tester.tap(find.widgetWithText(ListTile, name));
      await _settle(tester);
    }
    final started = card().columnId, said = card().comments.length;
    // Looking is not doing: the sign at the start opens the card like the rest of the line.
    await tester.tap(find.descendant(of: find.widgetWithText(CardRow, title), matching: find.byType(CardSign)));
    await _settle(tester);
    expect(find.byType(CardScreen), findsOneWidget);
    expect(card().columnId, started);
    navigator.currentState!.pop();
    await _settle(tester);
    // Asked, and thought better of: something typed is not thrown away in silence.
    await choose(ws.board(card().boardId)!.columns.firstWhere((column) => column.kind == 'done').name);
    expect(kind(), 'normal');
    await tester.enterText(find.byType(TextField).last, 'Telefonda anlattım');
    await tester.pump();
    await tester.tap(find.widgetWithText(OutlinedButton, t('cancel')));
    await _settle(tester);
    expect(find.text(t('unsavedTitle')), findsOneWidget);
    await tester.tap(find.widgetWithText(TextButton, t('unsavedStay')));
    await _settle(tester);
    // Done, with the words.
    await tester.tap(find.widgetWithText(FilledButton, t('complete')));
    await _settle(tester);
    expect(kind(), 'done');
    expect(card().comments.length, said + 1);
    expect(find.text(t('changeStatus')), findsNothing);
    expect((book.call('GET', '/w/${book.id}/home')['done'] as List).first['title'], title);
    // And back, without a word.
    tab.value = homeTab;
    await now.savePrefs({'homeTab': 'done'});
    await now.invalidate((_) => true);
    await _settle(tester);
    await choose(ws.column(started)!.name);
    await tester.tap(find.widgetWithText(FilledButton, t('change')));
    await _settle(tester);
    expect(kind(), 'normal');
    expect(card().comments.length, said + 1);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    now.close();
    accounts.session = null;
  });

  testWidgets('turning a tablet keeps a half-written comment and the column in view', (tester) async {
    language = 'tr';
    addTearDown(tester.view.reset);
    final (:book, :card, :now) = await _start(tester);
    tester.view..physicalSize = const Size(800, 1280)..devicePixelRatio = 1;
    await tester.pumpWidget(_app(now));
    await _settle(tester);
    navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => CardScreen(card)));
    await _settle(tester);
    final field = find.descendant(of: find.byType(Composer), matching: find.byType(TextField));
    await tester.ensureVisible(field);
    await tester.enterText(field, 'yarım kalan yorum');
    for (final size in const [Size(1280, 800), Size(800, 1280)]) {
      tester.view.physicalSize = size;
      await _settle(tester);
      expect(find.text('yarım kalan yorum'), findsOneWidget);
    }
    navigator.currentState!.pop();
    await _settle(tester);
    openBoard((book.workspace['boards'] as List).first['id']);
    tester.view.physicalSize = const Size(400, 800);
    await _settle(tester);
    PageController pages() => tester.widget<PageView>(find.byType(PageView)).controller!;
    pages().jumpToPage(2);
    await _settle(tester);
    tester.view.physicalSize = const Size(800, 400);
    await _settle(tester);
    expect(pages().page, closeTo(2, .01));
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    now.close();
    accounts.session = null;
  });

  for (final (tongue, text) in [('tr', 'Her işin nerede\nkaldığı belli.'), ('en', 'Know where\nevery job stands.')]) {
    testWidgets('store banner: $tongue', (tester) async {
      await tester.runAsync(_fonts);
      tester.view..physicalSize = const Size(1024, 500)..devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final edge = GlobalKey();
      late final ui.Image icon;
      await tester.runAsync(() async => icon = (await (await ui.instantiateImageCodec(File('../web/public/icon-512.png').readAsBytesSync())).getNextFrame()).image);
      await tester.pumpWidget(RepaintBoundary(key: edge, child: Directionality(textDirection: TextDirection.ltr, child: ColoredBox(color: const Color(0xFF03301E), child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 72),
        child: Row(children: [
          Expanded(child: Text(text, style: const TextStyle(fontFamily: 'Mona Sans', fontWeight: FontWeight.w700, fontSize: 66, height: 1.1, letterSpacing: -1.6, color: Color(0xFFF1F6E8)))),
          ClipRRect(borderRadius: BorderRadius.circular(56), child: RawImage(image: icon, width: 260, height: 260, filterQuality: FilterQuality.medium)),
        ]),
      )))));
      await _keep(tester, edge, 'play/$tongue/banner.png');
    }, skip: _folder == null);
  }
  for (final tongue in ['tr', 'en']) {
    for (final MapEntry(key: store, value: size) in _sizes.entries) {
      testWidgets('store pictures: $store, $tongue', (tester) async {
        language = tongue;
        await tester.runAsync(_fonts);
        tester.view..physicalSize = size..devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        debugDisableShadows = false;
        final (:book, :card, :now) = await _start(tester);
        final tr = turkish;
        final shots = <(String, String, Widget, bool, Future<void> Function()?)>[
          ('1-home', tr ? 'Her işin nerede\nkaldığı belli.' : 'Know where\nevery job stands.', const Shell(), false, null),
          ('2-board', tr ? 'Kartı sürükleyin,\niş ilerlesin.' : 'Drag the card,\nmove the job.', const Shell(), false, () async { tab.value = boardsTab; }),
          ('3-card', tr ? 'Alt işler, dosyalar ve\nkonuşma tek kartta.' : 'Subtasks, files and\ncomments on one card.', CardScreen(card), false, null),
          ('4-following', tr ? 'Takip ettiğiniz işler\nne durumda, görün.' : 'See how the jobs\nyou follow are going.', const Shell(), true, () async { await tester.runAsync(() => now.savePrefs({'homeTab': 'following'})); }),
          ('5-institutions', tr ? 'Kurumu arayın,\nyol tarifini açın.' : 'Call the client,\nget directions.', OrganizationScreen((book.workspace['organizations'] as List).first['id']), false, null),
        ];
        for (final (name, text, screen, dark, act) in shots) {
          final edge = GlobalKey();
          tab.value = 0;
          // The screen before must be gone: the navigator would be carried over.
          await tester.pumpWidget(const SizedBox());
          await tester.pumpWidget(_Poster(key: ValueKey(name), text: text, size: size, screen: ListenableBuilder(listenable: now, builder: (_, _) => Shell(key: ValueKey(name))), dark: dark, edge: edge));
          Future<void> settle() => _settle(tester);
          await settle();
          // Opened the way a person does, so it has the arrow back.
          if (screen is! Shell) { navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => screen)); await settle(); }
          if (act != null) { await act(); await settle(); }
          await _keep(tester, edge, '$store/$tongue/$name.png');
        }
        await tester.pumpWidget(const SizedBox());
        now.close();
        accounts.session = null;
        debugDisableShadows = true;
      }, skip: _folder == null);
    }
  }
}
