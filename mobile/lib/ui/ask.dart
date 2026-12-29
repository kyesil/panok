import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'text.dart';

class AskScreen extends StatefulWidget {
  const AskScreen({super.key});
  @override
  State<AskScreen> createState() => _AskScreenState();
}

class _AskScreenState extends State<AskScreen> {
  final _text = TextEditingController();
  final _scroll = ScrollController();
  /// One conversation per scope: what was said about one board stays with it.
  final _talks = <String?, List<Json>>{};
  List<Json> get _turns => _talks.putIfAbsent(_board, () => []);
  String? _board;
  bool _busy = false;
  @override
  void dispose() { _text.dispose(); _scroll.dispose(); super.dispose(); }

  Future<void> _ask(String question) async {
    if (question.trim().isEmpty || _busy) return;
    setState(() { _turns.add({'role': 'user', 'content': question.trim()}); _busy = true; _text.clear(); });
    final recent = _turns.length > 19 ? _turns.sublist(_turns.length - 19) : _turns;
    final result = await attempt<Object>(() async => await session.api.call('POST', '${session.base}/ai/ask', body: {'boardId': ?_board, 'turns': recent}, timeout: const Duration(minutes: 3)));
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (result is Map) { _turns.add({'role': 'assistant', 'content': result['answer']}); } else { _text.text = _turns.removeLast()['content']; }
    });
    WidgetsBinding.instance.addPostFrameCallback((_) { if (_scroll.hasClients) _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 240), curve: Curves.easeOutCubic); });
  }

  @override
  Widget build(BuildContext context) {
    final ready = ws.ai != null;
    return Scaffold(
      appBar: AppBar(title: Text(t('askPanok')), actions: [if (_turns.isNotEmpty) TextButton(onPressed: _busy ? null : () => setState(_turns.clear), child: Text(t('newChat')))]),
      body: Reading(child: SafeArea(child: !ready ? Empty(t('aiNeedsSetup'), hint: ws.canManage ? null : t('onlyAdmin'), action: ws.canManage ? t('openWeb') : null, onAction: () => openUrl(session.account.server.resolve('/ui/w/${ws.id}/settings/ai'))) : Column(children: [
        Expanded(child: ListView(controller: _scroll, padding: const EdgeInsets.all(16), children: [
          if (_turns.isEmpty) ...[
            Text(t('askIntro'), style: context.type.bodyMedium!.copyWith(color: context.shades.muted)), const SizedBox(height: 14),
            for (var i = 0; i < 3; i++) Padding(padding: const EdgeInsets.only(bottom: 8), child: OutlinedButton(style: OutlinedButton.styleFrom(alignment: Alignment.centerLeft), onPressed: () => _ask(t('askExamples.$i')), child: Text(t('askExamples.$i')))),
          ],
          for (final turn in _turns) turn['role'] == 'user'
            ? Align(alignment: Alignment.centerRight, child: Container(margin: const EdgeInsets.fromLTRB(48, 6, 0, 10), padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10), decoration: BoxDecoration(color: context.hue('sage').ground, borderRadius: BorderRadius.circular(12)), child: Text(turn['content'], style: TextStyle(color: context.hue('sage').ink))))
            : Padding(padding: const EdgeInsets.only(bottom: 14), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [const Avatar(id: null, name: 'Panok', size: 26), const SizedBox(width: 10), Expanded(child: RichBody(turn['content']))])),
          if (_busy) Row(children: [const Avatar(id: null, name: 'Panok', size: 26), const SizedBox(width: 10), Text('${t('thinking')}…', style: context.type.bodyMedium!.copyWith(color: context.shades.muted))]),
        ])),
        SizedBox(height: 48, child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12), children: [
          for (final (id, name) in [(null, t('askWhole')), for (final board in ws.boards) (board.id, board.name)]) Padding(padding: const EdgeInsets.only(right: 8), child: ChoiceChip(label: Text(name), selected: _board == id, onSelected: _busy ? null : (_) => setState(() => _board = id), showCheckmark: false, selectedColor: context.hue('sage').ground, side: BorderSide(color: _board == id ? context.colors.primary : context.shades.line), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)))),
        ])),
        Padding(padding: const EdgeInsets.fromLTRB(12, 6, 12, 12), child: TextField(controller: _text, minLines: 1, maxLines: 5, maxLength: 4000, textCapitalization: TextCapitalization.sentences, textInputAction: TextInputAction.send, onSubmitted: _ask, decoration: InputDecoration(hintText: t('askPlaceholder'), counterText: '', suffixIcon: IconButton(onPressed: _busy ? null : () => _ask(_text.text), tooltip: t('send'), icon: const Icon(LucideIcons.sendHorizontal, size: 20))))),
      ]))),
    );
  }
}
