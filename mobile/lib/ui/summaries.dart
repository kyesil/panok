import 'dart:convert';

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';

import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'home.dart';

const _periods = ['day', 'week', 'month', 'year'];

/// What happened in a day, a week, a month or a year: to be read here, passed on as a file, or sent by itself when the period ends.
class Summaries extends StatefulWidget {
  const Summaries({super.key, this.asked = const {}});
  /// The one a notification was about: about, period, from and to.
  final Map<String, String> asked;
  @override
  State<Summaries> createState() => _SummariesState();
}

class _SummariesState extends State<Summaries> with AutomaticKeepAliveClientMixin {
  late String _about = widget.asked['about'] ?? 'me', _period = widget.asked['period'] ?? 'day', _which = widget.asked['from'] == null ? 'current' : 'sent';
  @override
  bool get wantKeepAlive => true;

  String get _path => '${session.base}/summary?${Uri(queryParameters: {'about': _about, 'period': _period, 'lang': language, if (_which == 'sent') ...{'from': widget.asked['from'], 'to': widget.asked['to']} else 'which': _which}).query}';
  String get _wishes => '${session.base}/summaries';
  String _name(String about) => about == 'me' ? t('aboutMyself') : about == 'workspace' ? ws.name : ws.board(about)?.name ?? '';
  void _choose({String? about, String? period, String? which}) => setState(() { _about = about ?? _about; _period = period ?? _period; _which = which ?? (_which == 'sent' ? 'last' : _which); });

  Future<void> _want(String period, String? via) async {
    final from = session, path = _wishes;
    await attempt<Object>(() async => await from.api.call('PUT', path, body: {'about': _about, 'period': period, 'via': via}));
    await from.resource(path).refresh();
  }

  Future<void> _pick<T>(String title, Map<T, String> options, T value, void Function(T) onChosen) => sheet<void>(context, title: title, builder: (inner) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final MapEntry(:key, value: text) in options.entries) ListTile(title: Text(text), selected: key == value, trailing: key == value ? const Icon(LucideIcons.check, size: 18) : null, onTap: () { Navigator.pop(inner); if (key != value) onChosen(key); }),
  ]));

  @override
  Widget build(BuildContext context) {
    super.build(context);
    const chevron = Icon(LucideIcons.chevronRight, size: 18);
    final hour = switch (session.prefs['summaryHour']) { final num hour => hour.toInt(), _ => 18 };
    String clock(int hour) => '${'$hour'.padLeft(2, '0')}:00';
    // Around everything, so that a server without summaries says so once.
    return Reading(child: Watch(_wishes, key: ValueKey(_wishes), builder: (context, data, item) {
      final wishes = (data as List).cast<Json>(), others = {for (final wish in wishes) if (wish['about'] != _about) '${wish['about']}'}.where((about) => _name(about).isNotEmpty).toList();
      return ListView(padding: const EdgeInsets.only(top: 7, bottom: 16), children: [
      Panel(child: ListTile(title: Text(_name(_about)), subtitle: Text(t('summaryAbout')), trailing: chevron, onTap: () => _pick(t('summaryAbout'), {'me': t('aboutMyself'), 'workspace': ws.name, for (final board in ws.boards) board.id: board.name}, _about, (about) => _choose(about: about)))),
      Padding(padding: const EdgeInsets.fromLTRB(8, 7, 8, 4), child: Segments(options: {for (final period in _periods) period: t('periods.$period')}, value: _period, onChanged: (period) => _choose(period: period))),
      Padding(padding: const EdgeInsets.fromLTRB(8, 0, 8, 7), child: Segments(options: {'current': t('periodCurrent'), 'last': t('periodLast')}, value: _which, onChanged: (which) => _choose(which: which))),
      Watch(_path, key: ValueKey(_path), builder: (context, data, item) => _Shown(data as Json, error: item.error)),
      Heading(t('summarySend', _name(_about))),
          Panel(child: Lines([
            for (final (period, via) in _periods.map((period) => (period, wishes.where((wish) => wish['about'] == _about && wish['period'] == period).firstOrNull?['via'] as String?))) ListTile(
              title: Text(t('periodEnds.$period')), subtitle: Text(t(via == 'mail' ? 'summaryMail' : via == 'md' ? 'summaryFile' : 'summaryOff')), trailing: chevron,
              onTap: () => _pick<String?>(t('periodEnds.$period'), {null: t('summaryOff'), if (session.mailReady || via == 'mail') 'mail': t('summaryMail'), 'md': t('summaryFile')}, via, (via) => _want(period, via)),
            ),
            ListTile(title: Text(t('summaryHour')), subtitle: Text(clock(hour)), trailing: chevron, onTap: () => _pick(t('summaryHour'), {for (var hour = 0; hour < 24; hour++) hour: clock(hour)}, hour, (hour) async { if (await attempt(() async { await session.savePrefs({'summaryHour': hour}); return true; }) != null && mounted) setState(() {}); })),
          ])),
          if (others.isNotEmpty) Padding(padding: const EdgeInsets.fromLTRB(9, 7, 9, 0), child: Text('${t('summaryAlso')} ${others.map(_name).join(', ')}', style: context.type.bodyMedium!.copyWith(color: context.shades.muted))),
      ]);
    }));
  }
}

class _Shown extends StatefulWidget {
  const _Shown(this.data, {this.error});
  final Json data;
  final Object? error;
  @override
  State<_Shown> createState() => _ShownState();
}

class _ShownState extends State<_Shown> {
  static const _first = 8;
  final _whole = <String>{};

  Future<void> _share(BuildContext context) async {
    final data = widget.data, box = context.findRenderObject() as RenderBox?;
    await attempt<Object>(() async => await SharePlus.instance.share(ShareParams(
      files: [XFile.fromData(utf8.encode('${data['markdown']}'), mimeType: 'text/markdown')], fileNameOverrides: ['${data['file']}'], subject: '${data['title']}: ${data['about']}',
      // An iPad wants to know where its bubble points.
      sharePositionOrigin: box == null || !box.hasSize ? null : box.localToGlobal(Offset.zero) & box.size,
    )));
  }

  @override
  Widget build(BuildContext context) {
    final data = widget.data, muted = context.type.bodyMedium!.copyWith(color: context.shades.muted);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (widget.error != null) OfflineNote(widget.error!),
      Panel(child: Padding(padding: const EdgeInsets.fromLTRB(8, 7, 8, 8), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('${data['title']}: ${data['about']}', style: context.type.titleMedium),
        Text('${data['range']}', style: muted),
        const SizedBox(height: 7),
        Wrap(spacing: 18, runSpacing: 6, children: [for (final number in (data['numbers'] as List).cast<Json>()) MergeSemantics(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${number['value']}', style: context.type.titleLarge!.copyWith(fontFeatures: const [FontFeature.tabularFigures()])), Text('${number['label']}', style: muted),
        ]))]),
        if (data['quiet'] == true) Padding(padding: const EdgeInsets.only(top: 7), child: Text(t('summaryQuiet'), style: muted)),
        const SizedBox(height: 8),
        Builder(builder: (context) => OutlinedButton.icon(onPressed: () => _share(context), icon: const Icon(LucideIcons.share2, size: 17), label: Text(t('summaryShare')))),
      ]))),
      for (final list in (data['lists'] as List).cast<Json>()) if ((list['items'] as List).cast<Json>() case final items) ...[
        Heading('${list['title']} (${list['total']})'),
        Panel(child: Lines([
          for (final item in _whole.contains(list['key']) ? items : items.take(_first)) ListTile(
            dense: true, title: Text('${item['text']}', style: context.type.bodyLarge), subtitle: '${item['note'] ?? ''}'.isEmpty ? null : Text('${item['note']}', style: muted),
            onTap: item['cardId'] == null ? null : () => openCard(item['cardId']),
          ),
          if (items.length > _first && !_whole.contains(list['key'])) TextButton(onPressed: () => setState(() => _whole.add(list['key'])), child: Text(t('showMore'))),
        ])),
      ],
    ]);
  }
}
