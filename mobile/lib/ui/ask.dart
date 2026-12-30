import 'dart:async';

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'home.dart';
import 'shell.dart';
import 'text.dart';

String get _list => '${session.base}/ai/talks';
String _pathOf(String talk) => '$_list/$talk';
/// Half-written questions wait for whoever comes back.
final _typed = <String, String>{};

/// Asks, and writes both question and answer into the conversation. Belongs to no screen: whoever leaves finds the answer in the list.
Future<void> _ask(String talk, String question, {String? board}) async {
  final here = session, base = here.base, item = here.resource(_pathOf(talk)), old = item.data as Json?;
  final before = [...?(old?['turns'] as List?)];
  if (before.isNotEmpty && before.last['role'] == 'user') before.removeLast();
  here.asking.add(talk);
  item.stale = false;
  item.edit(() => item.data = <String, dynamic>{'id': talk, 'title': old?['title'] ?? question, 'boardId': old?['boardId'] ?? board, 'updatedAt': DateTime.now().toUtc().toIso8601String(), 'waiting': true, 'failed': null, 'turns': [...before, {'role': 'user', 'content': question}]});
  // The choice made on the website holds here too, as long as that connection exists.
  final wanted = here.prefs['ask:${here.workspaceId}'], ai = here.workspace?.ai;
  final provider = wanted is String && ((wanted == 'chatgpt' && ai?['plan'] != null) || ((ai?['choices'] as List?) ?? const []).any((one) => one['id'] == wanted)) ? wanted : null;
  ApiError? why;
  try {
    final answer = (await here.api.call('POST', '$base/ai/ask', body: {'talk': talk, 'question': question, 'boardId': ?board, 'provider': ?provider}, timeout: const Duration(minutes: 5)))['answer'];
    item.edit(() => item.data = {...item.data as Json, 'waiting': false, 'turns': [...item.data['turns'] as List, {'role': 'assistant', 'content': answer}]});
  } on ApiError catch (error) {
    why = error;
    item.edit(() => item.data = {...item.data as Json, 'waiting': false, 'failed': {'code': error.code}});
  }
  here.asking.remove(talk);
  // The server knows better: with a lost connection the answer may still be on its way there.
  if (why == null || why.status == 0) await item.refresh();
  await here.invalidate((path) => path == '$base/ai/talks');
}

/// What was asked lately, with the next question below it. A conversation opens over the list and leads back to it.
class AskView extends StatefulWidget {
  const AskView({super.key});
  @override
  State<AskView> createState() => _AskViewState();
}

class _AskViewState extends State<AskView> {
  String? _board;
  Timer? _again;
  @override
  void initState() { super.initState(); tab.addListener(_shown); }
  @override
  void dispose() { tab.removeListener(_shown); _again?.cancel(); super.dispose(); }
  /// Asked on the website meanwhile, perhaps.
  void _shown() { if (tab.value == askTab && ws.ai != null) unawaited(session.resource(_list).refresh()); }

  void _begin(String question) {
    final talk = newId();
    unawaited(_ask(talk, question, board: _board));
    _open(talk);
  }
  void _open(String talk) => navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => TalkScreen(talk)));

  Future<void> _remove(BuildContext context, Json item) async {
    if (!await confirm(context, title: t('deleteTalk'), text: t('deleteTalkAsk', item['title']), action: t('delete'))) return;
    final here = session;
    if (await attempt<Object>(() async => await here.api.call('DELETE', _pathOf(item['id'])) as Object? ?? true) != null) await here.resource(_list).refresh();
  }

  @override
  Widget build(BuildContext context) {
    final board = ws.board(_board);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Head(t('askPanok')),
      if (onPhone) Empty(t('askNeedsAccount'), hint: t('signInAndSyncHint'), action: t('signInAndSync'), onAction: () => accounts.startAdding())
      else if (ws.ai == null) Empty(t('aiNeedsSetup'), hint: ws.canManage ? null : t('onlyAdmin'), action: ws.canManage ? t('openWeb') : null, onAction: () => openUrl(session.account.server.resolve('/ui/w/${ws.id}/settings/ai')))
      else ...[
        Expanded(child: Watch(_list, builder: (context, data, item) {
          final talks = (data['talks'] as List).cast<Json>();
          _again?.cancel();
          if (talks.any((one) => one['waiting'] == true)) _again = Timer(const Duration(seconds: 3), () { if (mounted && tab.value == askTab) unawaited(item.refresh()); });
          return RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(bottom: 8), children: [
            if (item.error != null) OfflineNote(item.error!),
            if (talks.isEmpty) Padding(padding: const EdgeInsets.fromLTRB(8, 4, 8, 0), child: Text(t('askIntro'), style: context.type.bodyMedium!.copyWith(color: context.shades.muted))),
            SingleChildScrollView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(8, 2, 4, 2), child: Row(children: [
              for (var i = 0; hasText('askExamples.$i'); i++) Padding(padding: const EdgeInsets.only(right: 4), child: ActionChip(
                label: Text(t('askExamples.$i')), backgroundColor: context.colors.surface, side: BorderSide(color: context.shades.line), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)), onPressed: () => _begin(t('askExamples.$i')),
              )),
            ])),
            if (talks.isNotEmpty) ...[
              Heading(t('askedBefore')),
              Panel(child: Lines([for (final one in talks) _row(context, one)])),
            ],
          ]));
        })),
        QuestionBox(place: _list, onAsk: _begin, lead: ws.boards.isEmpty ? null : ActionChip(
          avatar: board == null ? null : Container(width: 10, height: 10, decoration: BoxDecoration(color: context.hue(board.color).dot, borderRadius: BorderRadius.circular(3))),
          label: Row(mainAxisSize: MainAxisSize.min, children: [Flexible(child: Text(board?.name ?? t('askWhole'), maxLines: 1, overflow: TextOverflow.ellipsis)), const SizedBox(width: 2), Icon(LucideIcons.chevronDown, size: 15, color: context.shades.muted)]),
          backgroundColor: context.colors.surface, side: BorderSide(color: context.shades.line), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          onPressed: () => sheet<void>(context, title: t('askPanok'), builder: (inner) => Column(children: [
            for (final (id, name, color) in [(null, t('askWhole'), null), for (final item in ws.boards) (item.id, item.name, item.color)]) ListTile(
              leading: color == null ? const Icon(LucideIcons.layoutGrid, size: 18) : Container(width: 14, height: 14, margin: const EdgeInsets.all(2), decoration: BoxDecoration(color: context.hue(color).dot, borderRadius: BorderRadius.circular(4))),
              title: Text(name), trailing: id == board?.id ? const Icon(LucideIcons.check, size: 18) : null, onTap: () { Navigator.pop(inner); setState(() => _board = id); }),
          ])),
        )),
      ],
    ]);
  }

  Widget _row(BuildContext context, Json one) {
    final board = ws.board(one['boardId']), failed = one['failed'] != null, waiting = one['waiting'] == true;
    return InkWell(onTap: () => _open(one['id']), onLongPress: () => _remove(context, one), child: Padding(padding: const EdgeInsets.fromLTRB(7, 5, 2, 5), child: Row(children: [
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(one['title'], maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.titleSmall!.copyWith(fontWeight: FontWeight.w500)),
        Text(waiting ? '${t('thinking')}…' : failed ? t('noAnswer') : one['glimpse'] ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall!.copyWith(color: failed ? context.colors.error : null)),
        Text([?board?.name, ago(parseDate(one['updatedAt']))].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall),
      ])),
      IconButton(tooltip: '${t('delete')}: ${one['title']}', icon: Icon(LucideIcons.trash2, size: 18, color: context.shades.muted), onPressed: () => _remove(context, one)),
    ])));
  }
}

/// Where a question is written, at the foot of the list and of a conversation.
class QuestionBox extends StatefulWidget {
  const QuestionBox({super.key, required this.place, required this.onAsk, this.busy = false, this.lead});
  final String place;
  final ValueChanged<String> onAsk;
  final bool busy;
  final Widget? lead;
  @override
  State<QuestionBox> createState() => _QuestionBoxState();
}
class _QuestionBoxState extends State<QuestionBox> {
  late final TextEditingController _text;
  @override
  void initState() { super.initState(); _text = TextEditingController(text: _typed[widget.place])..addListener(() { _typed[widget.place] = _text.text; setState(() {}); }); }
  @override
  void dispose() { _text.dispose(); super.dispose(); }
  void _send() {
    final question = _text.text.trim();
    if (question.isEmpty || widget.busy) return;
    _text.clear();
    FocusManager.instance.primaryFocus?.unfocus();
    widget.onAsk(question);
  }
  @override
  Widget build(BuildContext context) => DecoratedBox(decoration: BoxDecoration(border: Border(top: BorderSide(color: context.shades.line))), child: Padding(padding: const EdgeInsets.fromLTRB(6, 3, 6, 6), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    if (widget.lead != null) Align(alignment: Alignment.centerLeft, child: widget.lead),
    TextField(controller: _text, minLines: 1, maxLines: 5, maxLength: 4000, textCapitalization: TextCapitalization.sentences, textInputAction: TextInputAction.send, onSubmitted: (_) => _send(), decoration: InputDecoration(hintText: t('askPlaceholder'), counterText: '', suffixIcon: IconButton(onPressed: widget.busy || _text.text.trim().isEmpty ? null : _send, tooltip: t('send'), color: context.colors.primary, icon: const Icon(LucideIcons.sendHorizontal, size: 20)))),
  ])));
}

class TalkScreen extends StatefulWidget {
  const TalkScreen(this.id, {super.key});
  final String id;
  @override
  State<TalkScreen> createState() => _TalkScreenState();
}

class _TalkScreenState extends State<TalkScreen> {
  final _scroll = ScrollController();
  Timer? _again;
  int _seen = 0;
  @override
  void dispose() { _again?.cancel(); _scroll.dispose(); super.dispose(); }

  /// Down to the newest question, so a long answer is read from its beginning.
  void _follow(int turns, bool waiting) {
    final now = turns * 2 + (waiting ? 1 : 0);
    if (now == _seen) return;
    final first = _seen == 0;
    _seen = now;
    if (!waiting && !first) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      final end = _scroll.position.maxScrollExtent;
      if (first || MediaQuery.disableAnimationsOf(context)) { _scroll.jumpTo(end); } else { unawaited(_scroll.animateTo(end, duration: const Duration(milliseconds: 240), curve: Curves.easeOutCubic)); }
    });
  }

  @override
  Widget build(BuildContext context) => Watch(_pathOf(widget.id),
    waiting: Scaffold(appBar: AppBar(title: Text(t('askPanok'))), body: const Bones(rows: 3)),
    builder: (context, data, item) {
      final turns = (data['turns'] as List).cast<Json>(), waiting = data['waiting'] == true, failed = data['failed'] as Map?, board = ws.board(data['boardId']);
      _again?.cancel();
      if (waiting && !session.asking.contains(widget.id)) _again = Timer(const Duration(milliseconds: 2500), () { if (mounted) unawaited(item.refresh()); });
      _follow(turns.length, waiting);
      const panok = Avatar(id: null, name: 'Panok', size: 26);
      return Scaffold(
        appBar: AppBar(titleSpacing: 0, title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(data['title'], maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.titleMedium),
          if (board != null) Text(board.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall),
        ])),
        body: Reading(child: SafeArea(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Expanded(child: SingleChildScrollView(controller: _scroll, padding: const EdgeInsets.all(8), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            for (final turn in turns) turn['role'] == 'user'
              ? Align(alignment: Alignment.centerRight, child: Container(margin: const EdgeInsets.fromLTRB(24, 3, 0, 5), padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 5), decoration: BoxDecoration(color: context.hue('sage').ground, borderRadius: BorderRadius.circular(12)), child: SelectableText(turn['content'], style: context.type.bodyMedium!.copyWith(color: context.hue('sage').ink))))
              : Padding(padding: const EdgeInsets.only(bottom: 7), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [panok, const SizedBox(width: 5), Expanded(child: RichBody(turn['content']))])),
            if (waiting) Semantics(liveRegion: true, child: Row(children: [panok, const SizedBox(width: 5), Text('${t('thinking')}…', style: context.type.bodyMedium!.copyWith(color: context.shades.muted)), const SizedBox(width: 5), const SizedBox.square(dimension: 14, child: CircularProgressIndicator(strokeWidth: 2))])),
            if (failed != null && !waiting) Semantics(liveRegion: true, child: Row(children: [
              Expanded(child: Text(errorText(ApiError('${failed['code']}', 0)), style: context.type.bodyMedium!.copyWith(color: context.colors.error))),
              TextButton(onPressed: () => _ask(widget.id, turns.last['content'], board: data['boardId']), child: Text(t('retry'))),
            ])),
          ]))),
          QuestionBox(place: widget.id, busy: waiting, onAsk: (question) => _ask(widget.id, question, board: data['boardId'])),
        ]))),
      );
    });
}
