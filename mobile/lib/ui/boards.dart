import 'dart:async';

import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'filter.dart';
import 'home.dart';
import 'shell.dart';
import 'status.dart';

/// Opens on the board left last. Its name leads to the others.
class BoardsView extends StatefulWidget {
  const BoardsView({super.key});
  @override
  State<BoardsView> createState() => _BoardsViewState();
}

Future<void> _createBoard(BuildContext context) async {
  final name = await askText(context, title: t('newBoard'), hint: t('boardName'), action: t('create'));
  if (name == null) return;
  final colors = hues.keys.toList();
  final made = await send('POST', '/boards', {'name': name, 'color': colors[ws.boards.length % colors.length], 'locale': language});
  if (made is Map) { await session.resource(session.base).refresh(); openBoard(made['id']); }
}

/// Shows a board in its tab, from wherever it was asked for.
void openBoard(String id) {
  if (session.prefs['board:${ws.id}'] != id) session.savePrefs({'board:${ws.id}': id}).ignore();
  navigator.currentState!.popUntil((route) => route.isFirst);
  tab.value = boardsTab;
}

Widget boardDot(BuildContext context, String? color, [double size = 14]) => Container(width: size, height: size, decoration: BoxDecoration(color: context.hue(color).dot, borderRadius: BorderRadius.circular(size * .3)));

class _BoardsViewState extends State<BoardsView> {
  /// Each board keeps its own filter while the app is open.
  final _filters = <String, CardFilter>{};

  void _choose(BuildContext context, String? now) => sheet<void>(context, title: t('boards'), builder: (inner) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final board in ws.boards) ListTile(leading: boardDot(inner, board.color), title: Text(board.name), subtitle: Text(board.columns.map((column) => column.name).join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis), trailing: board.id == now ? const Icon(LucideIcons.check, size: 18) : null, onTap: () => openBoard(board.id)),
    ListTile(leading: const Icon(LucideIcons.plus, size: 18), title: Text(t('newBoard')), onTap: () { Navigator.pop(inner); _createBoard(context); }),
    if (ws.archivedBoards.isNotEmpty) ...[
      Heading(t('archivedBoards')),
      for (final board in ws.archivedBoards) ListTile(title: Text(board.name), trailing: TextButton(onPressed: () { Navigator.pop(inner); send('PATCH', '/boards/${board.id}', {'archived': false}); }, child: Text(t('restoreBoard')))),
    ],
  ]));

  @override
  Widget build(BuildContext context) {
    final board = lastBoard();
    if (board == null) return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Head(t('boards'), onTitle: ws.archivedBoards.isEmpty ? null : () => _choose(context, null)), Empty(t('noBoards'), action: t('newBoard'), onAction: () => _createBoard(context))]);
    final list = session.prefs['view:${board.id}'] == 'list', wide = isWide(context);
    final filter = _filters[board.id] ??= CardFilter(boards: {board.id}, status: 'all', sort: 'position');
    // The board itself is not a filter someone chose.
    final shown = CardFilter(q: filter.q, who: filter.who, labels: filter.labels, orgs: filter.orgs, due: filter.due, status: 'all', sort: filter.sort);
    void turn() => session.savePrefs({'view:${board.id}': list ? 'board' : 'list'}).ignore();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Head(board.name, onTitle: () => _choose(context, board.id), place: false, search: wide, lead: Padding(padding: const EdgeInsets.only(right: 4), child: boardDot(context, board.color, 12)), tools: [
        if (wide) IconButton(tooltip: t(list ? 'board' : 'list'), icon: Icon(list ? LucideIcons.columns3 : LucideIcons.rows3), onPressed: turn),
        FilterButton(filter: shown, board: true, sorts: list, onChange: (next) => setState(() => _filters[board.id] = next.copy(boards: {board.id}))),
        IconButton(tooltip: '${t('more')}: ${board.name}', icon: const Icon(LucideIcons.ellipsisVertical), onPressed: () => _settings(context, board, [
          if (!wide) ListTile(leading: const Icon(LucideIcons.search, size: 20), title: Text(t('searchShort')), onTap: () { navigator.currentState!.pop(); openSearch(); }),
          if (!wide) ListTile(leading: Icon(list ? LucideIcons.columns3 : LucideIcons.rows3, size: 20), title: Text(t(list ? 'board' : 'list')), onTap: () { navigator.currentState!.pop(); turn(); }),
        ])),
      ]),
      // On the board the order is the one people made by hand.
      Expanded(child: Watch(key: ValueKey(board.id), (list ? filter : filter.copy(sort: 'position')).path(session.base, limit: 1000), builder: (context, data, item) {
        final cards = (data['cards'] as List).cast<Json>().map(CardData.new).toList();
        if (list) {
          return Reading(width: 1080, child: RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(bottom: 76), children: [
            if (item.error != null) OfflineNote(item.error!),
            if (cards.isEmpty) Empty(t(shown.active > 0 ? 'noMatch' : 'emptyBoard')),
            if (filter.sort != 'position' && cards.isNotEmpty) ...[const SizedBox(height: 4), Panel(child: Lines([for (final card in cards) CardRow(card, board: false, key: ValueKey(card.id))]))]
            else for (final column in board.columns) if (cards.where((card) => card.columnId == column.id).toList() case final own when own.isNotEmpty) ...[
              Heading(column.name, count: own.length), Panel(child: Lines([for (final card in own) CardRow(card, column: false, key: ValueKey(card.id))])),
            ],
          ])));
        }
        return Kanban(board: board, cards: cards);
      })),
    ]);
  }

  Future<void> _settings(BuildContext context, BoardData board, List<Widget> first) => sheet<void>(context, title: board.name, builder: (inner) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    ...first,
    Padding(padding: const EdgeInsets.fromLTRB(8, 2, 8, 6), child: Wrap(spacing: 5, runSpacing: 5, children: [for (final color in hues.keys) Semantics(button: true, selected: color == board.color, label: '${t('color')}: $color', child: InkWell(
      customBorder: const CircleBorder(), onTap: () { Navigator.pop(inner); send('PATCH', '/boards/${board.id}', {'color': color}); },
      child: Container(width: 44, height: 44, decoration: BoxDecoration(color: context.hue(color).ground, shape: BoxShape.circle, border: Border.all(color: color == board.color ? context.colors.primary : context.shades.line, width: color == board.color ? 2.5 : 1)), child: Center(child: Container(width: 14, height: 14, decoration: BoxDecoration(color: context.hue(color).dot, borderRadius: BorderRadius.circular(4))))),
    ))])),
    ListTile(leading: const Icon(LucideIcons.pencil, size: 20), title: Text(t('boardName')), subtitle: Text(board.name), onTap: () async { final name = await askText(inner, title: t('boardName'), start: board.name); if (name != null) { if (inner.mounted) Navigator.pop(inner); await send('PATCH', '/boards/${board.id}', {'name': name}); } }),
    ListTile(leading: const Icon(LucideIcons.archive, size: 20), title: Text(t('archiveBoard')), onTap: () async { Navigator.pop(inner); if (await send('PATCH', '/boards/${board.id}', {'archived': true}) != null) { toast(t('saved'), action: t('undo'), run: () => send('PATCH', '/boards/${board.id}', {'archived': false})); } }),
  ]));
}

/// Columns side by side: one and the edge of the next on a phone, as many as fit on a tablet.
/// Hold a card to pick it up; near an edge the board turns to the next column.
class Kanban extends StatefulWidget {
  const Kanban({super.key, required this.board, required this.cards});
  final BoardData board;
  final List<CardData> cards;
  @override
  State<Kanban> createState() => _KanbanState();
}

class _KanbanState extends State<Kanban> {
  var _pages = PageController(viewportFraction: .87);
  double _width = 0;
  final _keys = <String, GlobalKey>{};
  final _scrolls = <String, ScrollController>{};
  final _area = GlobalKey();
  Timer? _drift;
  Offset? _finger;
  int _edge = 0;
  String? _overColumn, _before, _lifted;
  int _page = 0;

  @override
  void dispose() { _drift?.cancel(); _pages.dispose(); for (final item in _scrolls.values) item.dispose(); super.dispose(); }

  /// The width of a column follows the screen, also when it is turned.
  void _fit(double width) {
    final share = width < 600 ? .87 : 320 / width;
    _width = width * share;
    if (share == _pages.viewportFraction) return;
    final old = _pages;
    _pages = PageController(viewportFraction: share, initialPage: _page);
    WidgetsBinding.instance.addPostFrameCallback((_) => old.dispose());
  }
  List<CardData> _of(String column) => widget.cards.where((card) => card.columnId == column).toList();

  void _pick(CardData card) {
    HapticFeedback.mediumImpact();
    setState(() => _lifted = card.id);
    _drift = Timer.periodic(const Duration(milliseconds: 16), (_) => _float());
  }
  void _drop() { _drift?.cancel(); _drift = null; _finger = null; _edge = 0; if (mounted) setState(() { _lifted = _overColumn = _before = null; }); }

  void _float() {
    final finger = _finger, box = _area.currentContext?.findRenderObject() as RenderBox?;
    if (finger == null || box == null) return;
    final at = box.globalToLocal(finger);
    // Sideways: wait a moment at the edge, so passing by does not turn the page.
    final side = at.dx < 34 ? -1 : at.dx > box.size.width - 34 ? 1 : 0;
    _edge = side == 0 || (_edge != 0 && _edge.sign != side) ? 0 : _edge + side;
    if (_edge.abs() == 24) {
      final next = (_page + side).clamp(0, widget.board.columns.length - 1);
      if (next != _page) { HapticFeedback.selectionClick(); _pages.animateToPage(next, duration: const Duration(milliseconds: 260), curve: Curves.easeOutCubic); }
      _edge = -20 * side;
    }
    // Read from where the finger is, not from drag events: the page may have turned under a finger that is holding still.
    final under = _pages.hasClients ? ((_pages.offset + at.dx) / (box.size.width * _pages.viewportFraction)).floor() : -1;
    if (under >= 0 && under < widget.board.columns.length) _hover(widget.board.columns[under].id, finger);
    final scroll = _scrolls[_overColumn];
    final push = at.dy < 90 ? -(90 - at.dy) / 8 : at.dy > box.size.height - 90 ? (at.dy - box.size.height + 90) / 8 : 0.0;
    if (scroll != null && scroll.hasClients && push != 0) scroll.jumpTo((scroll.offset + push).clamp(0, scroll.position.maxScrollExtent));
  }

  void _hover(String column, Offset finger) {
    String? before;
    for (final card in _of(column)) {
      if (card.id == _lifted) continue;
      final box = _keys[card.id]?.currentContext?.findRenderObject() as RenderBox?;
      if (box != null && finger.dy < box.localToGlobal(Offset(0, box.size.height / 2)).dy) { before = card.id; break; }
    }
    if (column != _overColumn || before != _before) setState(() { _overColumn = column; _before = before; });
  }

  @override
  Widget build(BuildContext context) => DragTarget<CardData>(
    onAcceptWithDetails: (details) {
      final column = _overColumn, before = _before;
      _drop();
      if (column != null) unawaited(moveCard(details.data, column, before));
    },
    builder: (context, _, _) => LayoutBuilder(builder: (context, room) { _fit(room.maxWidth); return _board(context); }),
  );

  Widget _board(BuildContext context) => PageView.builder(
    key: _area, controller: _pages, padEnds: false, itemCount: widget.board.columns.length + 1, onPageChanged: (page) => _page = page, clipBehavior: Clip.none,
    itemBuilder: (context, at) => _Alive(child: at == widget.board.columns.length
      ? Padding(padding: const EdgeInsets.fromLTRB(6, 2, 4, 0), child: Align(alignment: Alignment.topCenter, child: OutlinedButton.icon(onPressed: () async { final name = await askText(context, title: t('addColumn'), hint: t('columnName'), action: t('add')); if (name != null) await send('POST', '/boards/${widget.board.id}/columns', {'name': name}); }, icon: const Icon(LucideIcons.plus, size: 18), label: Text(t('addColumn')))))
      : _column(context, widget.board.columns[at], at)),
  );

  Widget _column(BuildContext context, ColumnData column, int at) {
    final cards = _of(column.id), hue = context.hue(widget.board.color);
    final line = Container(height: 3, margin: const EdgeInsets.only(bottom: 4), decoration: BoxDecoration(color: context.colors.primary, borderRadius: BorderRadius.circular(2)));
    return Container(
        margin: const EdgeInsets.fromLTRB(6, 2, 0, 6), decoration: BoxDecoration(color: _overColumn == column.id ? Color.alphaBlend(context.colors.primary.withValues(alpha: .08), hue.ground) : hue.ground, borderRadius: BorderRadius.circular(14)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(padding: const EdgeInsets.fromLTRB(7, 2, 2, 0), child: Row(children: [
            if (column.kind != 'normal') Padding(padding: const EdgeInsets.only(right: 3), child: Icon(column.kind == 'done' ? LucideIcons.circleCheck : LucideIcons.circleMinus, size: 17, color: hue.ink)),
            Expanded(child: Row(children: [
              Flexible(child: Semantics(header: true, child: Text(column.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.titleSmall!.copyWith(color: hue.ink)))),
              Padding(padding: const EdgeInsets.only(left: 4), child: Text('${cards.length}', style: context.type.bodyMedium!.copyWith(color: hue.ink))),
            ])),
            IconButton(tooltip: '${column.name}: ${t('more')}', icon: Icon(LucideIcons.ellipsis, size: 19, color: hue.ink), onPressed: () => _columnMenu(context, column, at, cards.length)),
          ])),
          Expanded(child: ListView(controller: _scrolls.putIfAbsent(column.id, ScrollController.new), padding: const EdgeInsets.fromLTRB(4, 2, 4, 4), children: [
            for (final card in cards) ...[
              if (_overColumn == column.id && _before == card.id) line,
              LongPressDraggable<CardData>(
                key: ValueKey(card.id), data: card, delay: const Duration(milliseconds: 280), hapticFeedbackOnStart: false, maxSimultaneousDrags: 1,
                onDragStarted: () => _pick(card), onDragUpdate: (details) => _finger = details.globalPosition, onDragEnd: (_) => _drop(), onDraggableCanceled: (_, _) => _drop(),
                feedback: Transform.rotate(angle: .025, child: SizedBox(width: _width - 28, child: Material(color: Colors.transparent, elevation: 10, borderRadius: BorderRadius.circular(10), child: Theme(data: Theme.of(context), child: BoardCard(card))))),
                childWhenDragging: Opacity(opacity: .35, child: BoardCard(card, key: _keys.putIfAbsent(card.id, GlobalKey.new))),
                child: BoardCard(card, key: _keys.putIfAbsent(card.id, GlobalKey.new)),
              ),
            ],
            if (_overColumn == column.id && _before == null) line,
            if (cards.isEmpty && _overColumn != column.id) Padding(padding: const EdgeInsets.symmetric(vertical: 7), child: Text(t('emptyColumn'), textAlign: TextAlign.center, style: context.type.bodyMedium!.copyWith(color: hue.ink))),
          ])),
          _QuickAdd(board: widget.board.id, column: column.id, ink: hue.ink),
        ]),
    );
  }

  Future<void> _columnMenu(BuildContext context, ColumnData column, int at, int count) {
    final columns = widget.board.columns, path = '/boards/${widget.board.id}/columns/${column.id}';
    return sheet<void>(context, title: column.name, builder: (inner) {
      Widget item(IconData icon, String text, VoidCallback run, {Widget? end}) => ListTile(leading: Icon(icon, size: 20), title: Text(text), trailing: end, onTap: run);
      void change(Json body) { Navigator.pop(inner); send('PATCH', path, body); }
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        item(LucideIcons.pencil, t('renameColumn'), () async { final name = await askText(inner, title: t('columnName'), start: column.name); if (name != null) change({'name': name}); }),
        if (at > 0) item(LucideIcons.arrowLeft, t('moveLeft'), () => change({'beforeId': columns[at - 1].id})),
        if (at < columns.length - 1) item(LucideIcons.arrowRight, t('moveRight'), () => change({'beforeId': at + 2 < columns.length ? columns[at + 2].id : null})),
        Heading(t('kind')),
        for (final (kind, name, icon) in [('normal', 'kindNormal', LucideIcons.circle), ('done', 'kindDone', LucideIcons.circleCheck), ('cancelled', 'kindCancelled', LucideIcons.circleMinus)]) item(icon, t(name), () => change({'kind': kind}), end: column.kind == kind ? const Icon(LucideIcons.check, size: 18) : null),
        const Divider(),
        item(LucideIcons.trash2, t('deleteColumn'), () async {
          var target = '';
          if (count > 0) {
            final chosen = await sheet<String>(inner, title: t('deleteColumn'), builder: (last) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Padding(padding: const EdgeInsets.fromLTRB(8, 0, 8, 4), child: Text(t('columnNotEmpty', count))),
              for (final other in columns) if (other.id != column.id) ListTile(title: Text(other.name), onTap: () => Navigator.pop(last, other.id)),
            ]));
            if (chosen == null) return;
            target = '?moveTo=$chosen';
          }
          if (inner.mounted) Navigator.pop(inner);
          await send('DELETE', '$path$target');
        }),
      ]);
    });
  }
}

class _Alive extends StatefulWidget {
  const _Alive({required this.child});
  final Widget child;
  @override
  State<_Alive> createState() => _AliveState();
}
class _AliveState extends State<_Alive> with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;
  @override
  Widget build(BuildContext context) { super.build(context); return widget.child; }
}

class BoardCard extends StatelessWidget {
  const BoardCard(this.card, {super.key});
  final CardData card;
  @override
  Widget build(BuildContext context) {
    final whose = forWhom(card);
    final foot = card.dueAt != null || card.subtasksTotal > 0 || card.commentCount > 0 || card.fileCount > 0 || card.assigneeIds.isNotEmpty;
    return Panel(margin: const EdgeInsets.only(bottom: 4), child: InkWell(onTap: () => openCard(card.id), child: Padding(padding: const EdgeInsets.fromLTRB(0, 2, 0, 5), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (card.labelIds.isNotEmpty) Padding(padding: const EdgeInsets.fromLTRB(6, 4, 0, 0), child: LabelChips(card.labelIds)),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        CardSign(card),
        Expanded(child: Padding(padding: const EdgeInsets.only(top: 7), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(card.title, style: context.type.titleSmall!.copyWith(fontWeight: FontWeight.w500)),
          if (card.excerpt.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 2), child: Text(card.excerpt, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.bodySmall)),
          if (whose != null) Padding(padding: const EdgeInsets.only(top: 2), child: Text(whose, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.labelMedium)),
        ]))),
        IconButton(tooltip: '${t('more')}: ${card.title}', constraints: const BoxConstraints(minWidth: 40, minHeight: 34), padding: EdgeInsets.zero, style: IconButton.styleFrom(minimumSize: const Size(40, 34), tapTargetSize: MaterialTapTargetSize.shrinkWrap), icon: Icon(LucideIcons.ellipsis, size: 19, color: context.shades.muted), onPressed: () => cardMenu(context, card, order: true)),
      ]),
      if (foot) Padding(padding: const EdgeInsets.fromLTRB(6, 3, 6, 0), child: Row(children: [Expanded(child: Wrap(spacing: 5, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [DueChip(card), Counts(card, text: card.excerpt.isEmpty)])), Avatars(card.assigneeIds)])),
    ]))));
  }
}

/// Type, press done, type the next one.
class _QuickAdd extends StatefulWidget {
  const _QuickAdd({required this.board, required this.column, required this.ink});
  final String board, column;
  final Color ink;
  @override
  State<_QuickAdd> createState() => _QuickAddState();
}
class _QuickAddState extends State<_QuickAdd> {
  final _text = TextEditingController();
  final _focus = FocusNode();
  final _unsaved = <({String id, String title})>[];
  bool _open = false;
  @override
  void initState() { super.initState(); _focus.addListener(() { if (!_focus.hasFocus && _text.text.trim().isEmpty && mounted) setState(() => _open = false); }); }
  @override
  void dispose() { _text.dispose(); _focus.dispose(); super.dispose(); }
  Future<void> _add() async {
    final title = _text.text.trim();
    if (title.isEmpty) return _focus.unfocus();
    _text.clear();
    _focus.requestFocus();
    await _save((id: newId(), title: title));
  }
  Future<void> _save(({String id, String title}) card) async {
    if (_unsaved.contains(card)) setState(() => _unsaved.remove(card));
    if (await send('POST', '/cards', {'id': card.id, 'title': card.title, 'boardId': widget.board, 'columnId': widget.column}) == null && mounted) setState(() => _unsaved.add(card));
  }
  @override
  Widget build(BuildContext context) => Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final card in _unsaved) Unsaved(card.title, onRetry: () => _save(card), onDiscard: () => setState(() => _unsaved.remove(card))),
    _field(context),
  ]);
  Widget _field(BuildContext context) => _open
    ? Padding(padding: const EdgeInsets.fromLTRB(4, 0, 4, 4), child: TextField(controller: _text, focusNode: _focus, autofocus: true, maxLength: 300, textCapitalization: TextCapitalization.sentences, textInputAction: TextInputAction.done, onEditingComplete: _add, decoration: InputDecoration(hintText: t('cardTitle'), counterText: '', suffixIcon: IconButton(onPressed: _add, tooltip: t('add'), icon: const Icon(LucideIcons.check)))))
    : TextButton.icon(style: TextButton.styleFrom(foregroundColor: widget.ink, alignment: Alignment.centerLeft, padding: const EdgeInsets.symmetric(horizontal: 7)), onPressed: () => setState(() => _open = true), icon: const Icon(LucideIcons.plus, size: 18), label: Text(t('addCard')));
}
