import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:panok/core/theme.dart';
import 'package:panok/ui/toast.dart';

/// A message must never stand in front of what someone is writing.
void main() {
  final navigator = GlobalKey<NavigatorState>(), pages = ToastObserver();
  Widget app() => MaterialApp(
    navigatorKey: navigator, navigatorObservers: [pages], theme: buildTheme(Brightness.light), builder: (context, child) => ToastHost(child: child!),
    home: Scaffold(appBar: AppBar(title: const Text('Kart')), body: const Column(children: [Spacer(), TextField()])),
  );
  Future<void> say(WidgetTester tester, {String? action, VoidCallback? run}) async { toast('Denene', action: action, run: run); await tester.pumpAndSettle(); }

  testWidgets('it leaves the title bar and the box above the keyboard free', (tester) async {
    tester.view..physicalSize = const Size(1080, 2340)..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(app());
    await say(tester, action: 'Göster', run: () {});
    tester.view.viewInsets = const FakeViewPadding(bottom: 1000);
    await tester.tap(find.byType(TextField));
    await tester.pumpAndSettle();
    final note = tester.getRect(find.text('Denene'));
    expect(note.top, greaterThan(tester.getRect(find.byType(AppBar)).bottom));
    expect(note.bottom, lessThan(tester.getRect(find.byType(TextField)).top));
    await tester.enterText(find.byType(TextField), 'yazılıyor');
    expect(find.text('yazılıyor'), findsOneWidget);
    hideToast();
    await tester.pumpAndSettle();
  });

  testWidgets('it goes by itself, by a tap, by a swipe and with the next page', (tester) async {
    await tester.pumpWidget(app());
    await say(tester);
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    expect(find.text('Denene'), findsNothing);
    await say(tester);
    await tester.tap(find.text('Denene'));
    await tester.pumpAndSettle();
    expect(find.text('Denene'), findsNothing);
    await say(tester);
    await tester.drag(find.text('Denene'), const Offset(0, -60));
    await tester.pumpAndSettle();
    expect(find.text('Denene'), findsNothing);
    await say(tester);
    navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => const Scaffold()));
    await tester.pumpAndSettle();
    expect(find.text('Denene'), findsNothing);
  });

  testWidgets('it can be used above an open sheet, and its action runs once', (tester) async {
    await tester.pumpWidget(app());
    showModalBottomSheet<void>(context: navigator.currentContext!, builder: (_) => const SizedBox(height: 200, child: Text('Pencere')));
    await tester.pumpAndSettle();
    var runs = 0;
    await say(tester, action: 'Geri al', run: () => runs++);
    await tester.tap(find.text('Geri al'));
    await tester.pump(const Duration(milliseconds: 20));
    await tester.tap(find.text('Geri al'), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect([runs, find.text('Denene').evaluate().length, find.text('Pencere').evaluate().length], [1, 0, 1]);
  });
}
