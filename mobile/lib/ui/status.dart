import 'dart:async';
import 'dart:math';

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'filter.dart';

/// Asks where a card goes and what there is to say about it. With [columnId] the first is settled: what is left is the comment and the go-ahead.
Future<void> askStatus(BuildContext context, CardData card, [String? columnId]) =>
    sheet<void>(context, title: t('changeStatus'), drag: false, builder: (_) => _Status(card, columnId));

/// The column that finishes a card, or for a finished one the last working column.
ColumnData? nextFor(CardData card) {
  final columns = ws.board(card.boardId)?.columns ?? const <ColumnData>[];
  return ws.column(card.columnId)?.kind != 'normal' ? columns.where((item) => item.kind == 'normal').lastOrNull : columns.where((item) => item.kind == 'done').firstOrNull;
}

class _Status extends StatefulWidget {
  const _Status(this.card, this.columnId);
  final CardData card;
  final String? columnId;
  @override
  State<_Status> createState() => _StatusState();
}

class _StatusState extends State<_Status> {
  final _note = TextEditingController();
  // The id stays the same, so trying again never says it twice.
  final _noteId = newId();
  late final _from = widget.card.columnId;
  late String _board = widget.card.boardId;
  late String? _chosen = widget.columnId;
  bool _busy = false, _leaving = false;
  @override
  void dispose() { _note.dispose(); super.dispose(); }

  void _close() { setState(() => _leaving = true); WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) Navigator.pop(context); }); }

  Future<void> _save() async {
    final column = ws.column(_chosen), note = _note.text.trim();
    if (column == null || _busy) return;
    setState(() => _busy = true);
    // The words go first: when they cannot be kept, the card stays where it is and the text stays here.
    if (note.isNotEmpty && await send('POST', '/cards/${widget.card.id}/comments', {'id': _noteId, 'body': note}) == null) { if (mounted) setState(() => _busy = false); return; }
    if (mounted) _close();
    // What is finished goes on top, everything else to the end.
    await moveCard(widget.card, column.id, column.kind == 'done' ? session.firstIn(column.id) : null);
  }

  Widget _column(ColumnData column) {
    final here = column.id == _from, on = column.id == _chosen;
    return Semantics(button: true, selected: on, enabled: !here, child: Material(
      color: on ? context.hue('sage').ground : Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8), side: BorderSide(color: on ? context.colors.primary : context.shades.line, width: on ? 1.6 : 1)),
      child: InkWell(borderRadius: BorderRadius.circular(8), onTap: here ? null : () => setState(() => _chosen = column.id), child: Container(
        constraints: const BoxConstraints(minHeight: 48), padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
        child: Row(children: [
          StageDisc(_board, column.id), const SizedBox(width: 8),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text(column.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodyMedium!.copyWith(fontWeight: FontWeight.w600, color: here ? context.shades.muted : on ? context.hue('sage').ink : null)),
            if (here) Text(t('nowHere'), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall),
          ])),
        ]),
      )),
    ));
  }

  Widget _way(BuildContext context) {
    Widget stop(String board, String column, {required bool to}) => Flexible(child: Row(mainAxisSize: MainAxisSize.min, children: [
      StageDisc(board, column), const SizedBox(width: 7),
      Flexible(child: Text(ws.column(column)?.name ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodyMedium!.copyWith(fontWeight: to ? FontWeight.w600 : null, color: to ? null : context.shades.muted))),
    ]));
    return Row(children: [
      stop(widget.card.boardId, _from, to: false),
      Padding(padding: const EdgeInsets.symmetric(horizontal: 9), child: Icon(LucideIcons.arrowRight, size: 17, color: context.shades.muted)),
      stop(_board, widget.columnId!, to: true),
    ]);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: _note, builder: (context, _) => PopScope(
    canPop: _leaving || _note.text.trim().isEmpty,
    onPopInvokedWithResult: (popped, _) async { if (!popped && !_busy && await confirm(context, title: t('unsavedTitle'), text: t('unsavedAsk'), action: t('unsavedLeave'), stay: t('unsavedStay')) && mounted) _close(); },
    child: Padding(padding: const EdgeInsets.fromLTRB(12, 0, 12, 10), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text(widget.card.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.bodyMedium!.copyWith(color: context.shades.muted)),
      const SizedBox(height: 8),
      if (widget.columnId != null) _way(context) else ...[
      if (ws.boards.length > 1) Padding(padding: const EdgeInsets.only(bottom: 6), child: SingleChildScrollView(scrollDirection: Axis.horizontal, child: Row(children: [
        for (final board in [...ws.boards.where((board) => board.id == widget.card.boardId), ...ws.boards.where((board) => board.id != widget.card.boardId)])
          Padding(padding: const EdgeInsets.only(right: 4), child: Pick(board.name, on: board.id == _board, hue: context.hue(board.color), onTap: () => setState(() { if (_board != board.id) { _board = board.id; _chosen = null; } }))),
      ]))),
      Tiles(min: 150, gap: 6, children: [for (final column in ws.board(_board)?.columns ?? const <ColumnData>[]) _column(column)]),
      ],
      const SizedBox(height: 10),
      TextField(controller: _note, autofocus: true, minLines: 2, maxLines: 6, maxLength: 10000, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(labelText: '${t('statusNote')} (${t('optional')})', hintText: t('statusNoteHint'), alignLabelWithHint: true, counterText: '')),
      const SizedBox(height: 10),
      Row(children: [
        Expanded(child: OutlinedButton(onPressed: _busy ? null : () => Navigator.maybePop(context), child: Text(t('cancel')))), const SizedBox(width: 6),
        Expanded(child: FilledButton(onPressed: _chosen == null || _busy ? null : _save, child: Text(t(ws.column(_chosen)?.kind == 'done' ? 'complete' : 'change')))),
      ]),
    ])),
  ));
}

const _quietDays = 3;
/// What a card asks of whoever looks: late, waiting, answered. One sign, the most pressing.
({IconData icon, String text, Color color})? signOf(BuildContext context, CardData card) {
  final kind = ws.column(card.columnId)?.kind, last = card.lastActivity, muted = context.shades.muted;
  if (card.archived) return (icon: LucideIcons.archive, text: t('archived'), color: muted);
  if (kind != 'normal') return null; // The disc says so already.
  if (isLate(card)) return (icon: LucideIcons.clockAlert, text: t('overdue'), color: context.colors.error);
  if (card.dueAt != null && dayDistance(card.dueAt!) == 0) return (icon: LucideIcons.clock, text: t('today'), color: context.shades.warning);
  if (DateTime.now().difference(card.lastActivityAt) > const Duration(days: _quietDays)) return (icon: LucideIcons.hourglass, text: t('stale'), color: muted);
  if (last != null && last['actorId'] != session.userId && stepsOf(last['type'], (last['data'] as Map).cast<String, dynamic>()).any((step) => step.type == 'comment.added')) return (icon: LucideIcons.messageSquareText, text: t('newComment'), color: context.colors.primary);
  return null;
}

/// How far along its board a column is: dashed where it starts, fuller with every step, ticked at the end.
class StageDisc extends StatelessWidget {
  const StageDisc(this.boardId, this.columnId, {super.key, this.size = 20});
  final String boardId, columnId;
  final double size;
  @override
  Widget build(BuildContext context) {
    final board = ws.board(boardId), kind = ws.column(columnId)?.kind ?? 'normal';
    final working = [for (final column in board?.columns ?? const <ColumnData>[]) if (column.kind == 'normal') column.id];
    final color = kind == 'done' ? context.shades.success : kind == 'cancelled' ? context.shades.muted : context.hue(board?.color ?? 'sage').ink;
    return SizedBox.square(dimension: size, child: CustomPaint(
      painter: _Disc(kind, max(0, working.indexOf(columnId)) / max(1, working.length), color),
      child: kind == 'normal' ? null : Icon(kind == 'done' ? LucideIcons.check : LucideIcons.x, size: size * .6, color: kind == 'done' ? context.colors.surface : color),
    ));
  }
}

class _Disc extends CustomPainter {
  const _Disc(this.kind, this.part, this.color);
  final String kind;
  final double part;
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    final middle = size.center(Offset.zero), radius = size.width / 2 - 1.5;
    final line = Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = 1.7..strokeCap = StrokeCap.round, full = Paint()..color = color;
    if (kind == 'done') return canvas.drawCircle(middle, radius + .8, full);
    if (kind == 'normal' && part == 0) {
      for (var i = 0; i < 8; i++) { canvas.drawArc(Rect.fromCircle(center: middle, radius: radius), i * pi / 4, pi / 11, false, line); }
      return;
    }
    canvas.drawCircle(middle, radius, line);
    if (kind == 'normal') canvas.drawArc(Rect.fromCircle(center: middle, radius: radius - 2.6), -pi / 2, 2 * pi * part, true, full);
  }
  @override
  bool shouldRepaint(_Disc old) => old.kind != kind || old.part != part || old.color != color;
}

/// At the start of every card, to look at and not to press: how far it is, and below that what it asks for.
class CardSign extends StatelessWidget {
  const CardSign(this.card, {super.key});
  final CardData card;
  @override
  Widget build(BuildContext context) {
    final sign = signOf(context, card);
    return Semantics(label: [?ws.column(card.columnId)?.name, ?sign?.text].join(', '), excludeSemantics: true, child: SizedBox(width: 40, child: Padding(padding: const EdgeInsets.only(top: 7), child: Column(children: [
      StageDisc(card.boardId, card.columnId),
      if (sign != null) Padding(padding: const EdgeInsets.only(top: 5), child: Icon(sign.icon, size: 17, color: sign.color)),
    ]))));
  }
}
