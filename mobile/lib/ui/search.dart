import 'dart:async';

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/models.dart';
import '../core/recent.dart';
import '../core/theme.dart';
import 'boards.dart';
import 'common.dart';
import 'filter.dart';
import 'organizations.dart';

/// Cards come first. With nothing typed: the last searches, and what was opened from them.
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key});
  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _text = TextEditingController();
  /// What was opened before, as it stood when the screen was: what is opened now moves up next time, not under the finger.
  late final _before = foundBefore(session.prefs, ws.id);
  String _query = '';
  Timer? _wait;
  @override
  void dispose() { _wait?.cancel(); _text.dispose(); super.dispose(); }

  void _opened(String kind, String id) => session.savePrefs(rememberSearch(session.prefs, ws.id, _query, (kind: kind, id: id))).ignore();
  void _look(String value) { _wait?.cancel(); _text.value = TextEditingValue(text: value, selection: TextSelection.collapsed(offset: value.length)); setState(() => _query = value.trim()); }

  Widget _card(CardData card) => CardRow(card, key: ValueKey(card.id), onOpen: () => _opened('card', card.id));
  Widget _place(OrgData item) => OrganizationRow(item, key: ValueKey(item.id), onOpen: () => _opened('org', item.id));
  Widget _board(BoardData item) => ListTile(key: ValueKey(item.id), contentPadding: const EdgeInsets.symmetric(horizontal: 7), leading: Container(width: 14, height: 14, decoration: BoxDecoration(color: context.hue(item.color).dot, borderRadius: BorderRadius.circular(4))), title: Text(item.name, style: context.type.titleSmall), onTap: () { _opened('board', item.id); openBoard(item.id); });

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(titleSpacing: 0, title: Padding(padding: const EdgeInsets.only(right: 8), child: TextField(
      controller: _text, autofocus: true, maxLength: 200, textInputAction: TextInputAction.search, decoration: InputDecoration(hintText: t('search'), counterText: '', suffixIcon: _query.isEmpty ? null : IconButton(tooltip: t('remove'), icon: const Icon(LucideIcons.x, size: 18), onPressed: () => _look(''))),
      onChanged: (value) { _wait?.cancel(); _wait = Timer(const Duration(milliseconds: 220), () { if (mounted) setState(() => _query = value.trim()); }); },
    ))),
    body: Reading(child: _query.isEmpty ? _recent(context) : _results(context)),
  );

  Widget _results(BuildContext context) {
    final word = fold(_query), boards = ws.boards.where((item) => fold(item.name).contains(word)).toList(), places = ws.organizations.where((item) => fold(item.name).contains(word)).take(5).toList();
    return Watch(CardFilter(q: _query, status: 'all').path(session.base, limit: 50), builder: (context, data, _) {
      final cards = (data['cards'] as List).cast<Json>().map(CardData.new).toList();
      return ListView(keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, padding: const EdgeInsets.only(bottom: 12), children: [
        if (cards.isEmpty && boards.isEmpty && places.isEmpty) Empty(t('nothingFound')),
        if (cards.isNotEmpty) ...[Heading(t('cardsFound'), count: data['total']), Panel(child: Lines([for (final card in cards) _card(card)]))],
        if (boards.isNotEmpty) ...[Heading(t('boards')), Panel(child: Lines([for (final item in boards) _board(item)]))],
        if (places.isNotEmpty) ...[Heading(t('organizations')), Panel(child: Lines([for (final item in places) _place(item)]))],
      ]);
    });
  }

  Widget _recent(BuildContext context) => ListenableBuilder(listenable: session, builder: (context, _) {
    final words = searchedWords(session.prefs, ws.id), cleared = foundBefore(session.prefs, ws.id).isEmpty, before = cleared ? const <Found>[] : _before;
    final ids = [for (final item in before) if (item.kind == 'card') item.id];
    Widget list(Map<String, CardData> cards) {
      // What has been deleted or archived since is left out.
      final rows = [for (final item in before) ?switch (item.kind) {
        'card' => switch (cards[item.id]) { final card? => _card(card), _ => null },
        'org' => switch (ws.organization(item.id)) { final place? => _place(place), _ => null },
        _ => switch (ws.boards.where((board) => board.id == item.id).firstOrNull) { final board? => _board(board), _ => null },
      }];
      return rows.isEmpty ? const SizedBox() : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Heading(t('openedBefore')), Panel(child: Lines(rows))]);
    }
    Map<String, CardData> byId(dynamic data) => {for (final card in (data['cards'] as List).cast<Json>()) card['id'] as String: CardData(card)};
    return ListView(keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, padding: const EdgeInsets.only(bottom: 12), children: [
      if (words.isNotEmpty) Row(children: [
        Expanded(child: Semantics(label: t('searchedBefore'), child: SingleChildScrollView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.only(left: 6), child: Row(children: [
          for (final word in words) Padding(padding: const EdgeInsets.only(right: 4), child: ActionChip(
            avatar: Icon(LucideIcons.history, size: 15, color: context.shades.muted), label: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 200), child: Text(word, maxLines: 1, overflow: TextOverflow.ellipsis)),
            backgroundColor: context.colors.surface, side: BorderSide(color: context.shades.line), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)), onPressed: () => _look(word))),
        ])))),
        IconButton(tooltip: t('clearSearches'), icon: Icon(LucideIcons.x, size: 18, color: context.shades.muted), onPressed: () => session.savePrefs(forgetSearches(ws.id)).ignore()),
      ]),
      if (before.isEmpty) Watch(const CardFilter().path(session.base, limit: 12), builder: (context, data, _) {
        final cards = (data['cards'] as List).cast<Json>().map(CardData.new).toList();
        return cards.isEmpty ? const SizedBox() : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Heading(t('moving')), Panel(child: Lines([for (final card in cards) _card(card)]))]);
      }) else if (ids.isEmpty) list(const {}) else Watch(const CardFilter(status: 'all').path(session.base, limit: 50, extra: {'ids': ids.join(',')}), builder: (context, data, _) => list(byId(data))),
    ]);
  });
}
