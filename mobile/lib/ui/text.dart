import 'package:flutter/gestures.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';

final _token = RegExp(r'@\[([^\]]+)\]\(([0-9a-f-]{36}|panok)\)');

/// Writes "@Ayşe Yılmaz" and stores who was meant, so two people with one name are never mixed up.
class Composer extends StatefulWidget {
  const Composer({super.key, required this.onSend, this.start = '', this.autofocus = false, this.focus});
  final FocusNode? focus;
  final Future<bool> Function(String body) onSend;
  final String start;
  final bool autofocus;
  @override
  State<Composer> createState() => _ComposerState();
}

class _ComposerState extends State<Composer> {
  late final _text = TextEditingController(text: widget.start.replaceAllMapped(_token, (match) => '@${match[1]}'));
  late final _chosen = <String, String>{for (final match in _token.allMatches(widget.start)) match[1]!: match[2]!};
  bool _busy = false;
  ({int from, String word})? _asking;
  @override
  void dispose() { _text.dispose(); super.dispose(); }

  void _look(String value) {
    final caret = _text.selection.baseOffset;
    final match = caret < 0 ? null : RegExp(r'(?:^|\s)@([\p{L}\p{N}]*(?: [\p{L}\p{N}]*)?)$', unicode: true).firstMatch(value.substring(0, caret));
    setState(() => _asking = match == null ? null : (from: caret - match[1]!.length, word: match[1]!));
  }
  void _pick(String id, String name) {
    final asking = _asking!, before = _text.text.substring(0, asking.from), after = _text.text.substring(asking.from + asking.word.length).trimLeft();
    _text.value = TextEditingValue(text: '$before$name $after', selection: TextSelection.collapsed(offset: before.length + name.length + 1));
    setState(() { _chosen[name] = id; _asking = null; });
  }
  Future<void> _send() async {
    if (_text.text.trim().isEmpty || _busy) return;
    var body = _text.text.trim();
    // Longest names first: "@Ali Can" must not be read as "@Ali".
    for (final name in _chosen.keys.toList()..sort((a, b) => b.length - a.length)) {
      body = body.replaceAll(RegExp('@${RegExp.escape(name)}(?![\\p{L}\\p{N}\\]])', unicode: true), '@[$name](${_chosen[name]})');
    }
    setState(() => _busy = true);
    final ok = await widget.onSend(body);
    if (!mounted) return;
    setState(() { _busy = false; if (ok) { _text.clear(); _chosen.clear(); _asking = null; } });
  }

  @override
  Widget build(BuildContext context) {
    final word = _asking == null ? null : fold(_asking!.word);
    // Two colleagues with one name are told apart by their address, here and in the text itself.
    String called(MemberData member) => ws.members.any((other) => other.id != member.id && other.name == member.name) ? '${member.name} (${member.email.split('@').first})' : member.name;
    final people = word == null ? const <(String, String)>[] : [for (final member in ws.members) if (member.id != session.userId) (member.id, called(member)), if (!onPhone) ('panok', 'Panok')].where((person) => fold(person.$2).startsWith(word) || fold(person.$2).split(' ').any((part) => part.startsWith(word))).take(5).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (people.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 6), child: Panel(margin: EdgeInsets.zero, child: Lines([for (final (id, name) in people) ListTile(dense: true, minTileHeight: 46, leading: Avatar(id: id == 'panok' ? null : id, name: name), title: Text(name, style: context.type.bodyMedium), onTap: () => _pick(id, name))]))),
      TextField(
        controller: _text, focusNode: widget.focus, autofocus: widget.autofocus, minLines: 1, maxLines: 7, maxLength: 9000, onChanged: _look, textCapitalization: TextCapitalization.sentences, keyboardType: TextInputType.multiline,
        decoration: InputDecoration(hintText: t('writeComment'), counterText: '', suffixIcon: _busy ? const Padding(padding: EdgeInsets.all(14), child: SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))) : IconButton(onPressed: _text.text.trim().isEmpty ? null : _send, tooltip: t('send'), color: context.colors.primary, icon: const Icon(LucideIcons.sendHorizontal, size: 20))),
      ),
    ]);
  }
}

/// The small part of Markdown people and the assistant actually write: paragraphs, lists, bold, code, links and mentions.
class RichBody extends StatefulWidget {
  const RichBody(this.source, {super.key});
  final String source;
  @override
  State<RichBody> createState() => _RichBodyState();
}

class _RichBodyState extends State<RichBody> {
  final _taps = <TapGestureRecognizer>[];
  static final _inline = RegExp(r'@\[([^\]]+)\]\((?:[0-9a-f-]{36}|panok)\)|\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|`([^`]+)`|(https?://[^\s<>)]+)');
  void _clear() { for (final tap in _taps) tap.dispose(); _taps.clear(); }
  @override
  void dispose() { _clear(); super.dispose(); }

  void _follow(String target) {
    final card = RegExp(r'/ui/w/([0-9a-f-]{36})/c/([0-9a-f-]{36})').firstMatch(target);
    if (card != null && card[1] == ws.id) return openCard(card[2]!);
    final uri = session.account.server.resolve(target);
    if (const {'http', 'https', 'mailto', 'tel'}.contains(uri.scheme)) openUrl(uri);
  }

  List<InlineSpan> _spans(String text) {
    final out = <InlineSpan>[];
    var at = 0;
    InlineSpan link(String shown, String target) {
      final tap = TapGestureRecognizer()..onTap = () => _follow(target);
      _taps.add(tap);
      return TextSpan(text: shown, recognizer: tap, style: TextStyle(color: context.colors.primary, decoration: TextDecoration.underline, decorationColor: context.colors.primary));
    }
    for (final match in _inline.allMatches(text)) {
      if (match.start > at) out.add(TextSpan(text: text.substring(at, match.start)));
      out.add(match[1] != null ? TextSpan(text: '@${match[1]}', style: TextStyle(color: context.colors.primary, fontWeight: FontWeight.w600))
        : match[2] != null ? link(match[2]!, match[3]!) : match[4] != null ? TextSpan(text: match[4], style: const TextStyle(fontWeight: FontWeight.w600))
        : match[5] != null ? TextSpan(text: match[5], style: TextStyle(backgroundColor: context.colors.onSurface.withValues(alpha: .08))) : link(match[6]!, match[6]!));
      at = match.end;
    }
    if (at < text.length) out.add(TextSpan(text: text.substring(at)));
    return out;
  }

  @override
  Widget build(BuildContext context) {
    _clear();
    final lines = widget.source.trim().split('\n');
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [for (final line in lines) _line(line)]);
  }
  Widget _line(String line) {
    if (line.trim().isEmpty) return const SizedBox(height: 8);
    final item = RegExp(r'^\s*([-*•]|\d+[.)])\s+(.*)$').firstMatch(line), head = RegExp(r'^#{1,6}\s+(.*)$').firstMatch(line);
    if (item != null) return Padding(padding: const EdgeInsets.only(top: 2), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [SizedBox(width: 22, child: Text(RegExp(r'\d').hasMatch(item[1]!) ? item[1]! : '•')), Expanded(child: Text.rich(TextSpan(children: _spans(item[2]!))))]));
    return Text.rich(TextSpan(children: _spans(head?[1] ?? line)), style: head == null ? null : context.type.titleSmall);
  }
}
