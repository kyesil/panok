import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

import '../core/api.dart';
import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'home.dart';
import 'pickers.dart';
import 'safety.dart';
import 'text.dart';

class CardScreen extends StatefulWidget {
  const CardScreen(this.id, {super.key});
  final String id;
  @override
  State<CardScreen> createState() => _CardScreenState();
}

class _CardScreenState extends State<CardScreen> {
  bool _history = false;
  final _uploading = <String>[];
  Timer? _asking;
  int _answers = 0, _asked = 0;
  String get _path => '${session.base}/cards/${widget.id}';
  final _composer = GlobalKey(), _writing = FocusNode();
  int _seen = -1;
  @override
  void dispose() { _asking?.cancel(); _writing.dispose(); super.dispose(); }

  /// The answer arrives as a comment; look for it more often than usual, for a minute and a half.
  void _waitForAnswer(CardData card) {
    _answers = card.comments.where((comment) => comment['isAi'] == true).length;
    _asked = 0;
    _asking?.cancel();
    setState(() => _asking = Timer.periodic(const Duration(milliseconds: 2500), (timer) async {
      await session.resource(_path).refresh();
      if (!mounted) return;
      final now = CardData(session.resource(_path).data).comments.where((comment) => comment['isAi'] == true).length;
      if (now > _answers || ++_asked > 36) { timer.cancel(); setState(() => _asking = null); }
    }));
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: session, builder: (context, _) => Watch(_path,
    waiting: Scaffold(appBar: AppBar(), body: const Bones(rows: 4)),
    builder: (context, data, item) {
      final card = CardData(data), open = ws.column(card.columnId)?.kind == 'normal';
      if (item.error?.status == 404) return Scaffold(appBar: AppBar(), body: Empty(t('errors.not_found')));
      // Read once the server's copy has really been seen, not when it was only asked for.
      if (item.fresh && item.error == null && _seen != card.comments.length) { _seen = card.comments.length; WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) session.markRead(cardId: card.id); }); }
      return Scaffold(
        appBar: AppBar(title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(ws.column(card.columnId)?.name ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.titleMedium),
          Text('${ws.board(card.boardId)?.name ?? ''}${card.number > 0 ? ' · #${card.number}' : ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall),
        ]), titleSpacing: 0, actions: [
          IconButton(tooltip: t('comment'), icon: const Icon(LucideIcons.messageSquare, size: 21), onPressed: () { setState(() => _history = false); WidgetsBinding.instance.addPostFrameCallback((_) { final place = _composer.currentContext; if (place != null) Scrollable.ensureVisible(place, alignment: .1, duration: MediaQuery.disableAnimationsOf(place) ? Duration.zero : const Duration(milliseconds: 260), curve: Curves.easeOutCubic); _writing.requestFocus(); }); }),
          IconButton(onPressed: () => patchCard(card, {'watching': !card.watcherIds.contains(session.userId)}, {'watcherIds': card.watcherIds.contains(session.userId) ? (card.watcherIds.toList()..remove(session.userId)) : [...card.watcherIds, session.userId]}),
            icon: Icon(card.watcherIds.contains(session.userId) ? LucideIcons.eyeOff : LucideIcons.eye, size: 21), tooltip: t(card.watcherIds.contains(session.userId) ? 'unfollow' : 'follow')),
          IconButton(tooltip: t('more'), icon: const Icon(LucideIcons.ellipsisVertical), onPressed: () => _menu(context, card)),
        ]),
        body: Reading(width: 1080, child: RefreshIndicator(onRefresh: item.refresh, child: SingleChildScrollView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 40), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (item.error != null) OfflineNote(item.error!),
          if (card.archived) Padding(padding: const EdgeInsets.fromLTRB(16, 0, 8, 8), child: Row(children: [Expanded(child: Text(t('archived'))), TextButton(onPressed: () => patchCard(card, {'archived': false}, {'archivedAt': null}), child: Text(t('restore')))])),
          Halves(main: [
          _Title(card),
          Padding(padding: const EdgeInsets.fromLTRB(16, 10, 16, 14), child: Row(children: [
            Expanded(child: OutlinedButton.icon(onPressed: () => chooseColumn(context, card), icon: const Icon(LucideIcons.arrowRightLeft, size: 18), label: Text(ws.column(card.columnId)?.name ?? '', maxLines: 1, overflow: TextOverflow.ellipsis))), const SizedBox(width: 10),
            Expanded(child: open ? FilledButton.icon(onPressed: () => toggleDone(card), icon: const Icon(LucideIcons.check, size: 18), label: Text(t('complete'))) : OutlinedButton.icon(onPressed: () => toggleDone(card), icon: const Icon(LucideIcons.rotateCcw, size: 18), label: Text(t('reopen')))),
          ])),
          if (!isRoomy(context)) _Details(card),
          Heading(t('description')),
          _Description(card),
          Heading(t('subtasks'), count: card.subtasks.isEmpty ? null : card.subtasks.length),
          _Subtasks(card),
          Heading(t('files'), count: card.files.isEmpty ? null : card.files.length, trailing: TextButton.icon(onPressed: () => _attach(context, card), icon: const Icon(LucideIcons.paperclip, size: 18), label: Text(t('addFile')))),
          _files(context, card),
          ], side: [
          if (isRoomy(context)) Padding(padding: const EdgeInsets.only(top: 12), child: _Details(card)),
          Padding(key: const ValueKey('talk'), padding: const EdgeInsets.fromLTRB(16, 22, 16, 12), child: Segments(options: {'comments': '${t('comments')}${card.comments.isEmpty ? '' : ' (${card.comments.length})'}', 'history': t('history')}, value: _history ? 'history' : 'comments', onChanged: (value) => setState(() => _history = value == 'history'))),
          if (_history) Panel(child: Lines([for (final entry in card.activity) ActivityRow(entry, link: false)]))
          else ...[
            Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Composer(key: _composer, focus: _writing, onSend: (body) async {
              final made = await send('POST', '/cards/${card.id}/comments', {'body': body});
              if (made is Map && made['asksAssistant'] == true && mounted) _waitForAnswer(card);
              return made != null;
            })),
            if (_asking != null) ListTile(leading: const Avatar(id: null, name: 'Panok'), title: Text(t('assistantThinking')), trailing: const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))),
            for (final comment in card.comments) _comment(context, card, comment),
          ],
          ]),
        ])))),
      );
    }));

  Widget _comment(BuildContext context, CardData card, Json comment) {
    final mine = comment['authorId'] == session.userId && comment['isAi'] != true, name = comment['isAi'] == true ? 'Panok' : '${comment['author'] ?? '?'}';
    final Someone? other = mine || comment['isAi'] == true || comment['authorId'] == null ? null : (id: comment['authorId'], name: name);
    final menu = !mine && !ws.canManage && onPhone ? null : () => unawaited(sheet<void>(context, title: name, builder: (inner) => Column(children: [
        if (mine) ListTile(leading: const Icon(LucideIcons.pencil, size: 20), title: Text(t('edit')), onTap: () { Navigator.pop(inner); sheet<void>(context, title: t('edit'), builder: (last) => Padding(padding: const EdgeInsets.all(12), child: Composer(start: comment['body'], autofocus: true, onSend: (body) async { final ok = await send('PATCH', '/cards/${card.id}/comments/${comment['id']}', {'body': body}) != null; if (ok && last.mounted) Navigator.pop(last); return ok; }))); }),
        if (mine || ws.canManage) ListTile(leading: const Icon(LucideIcons.trash2, size: 20), title: Text(t('delete')), onTap: () async { Navigator.pop(inner); if (await confirm(context, title: t('delete'), text: t('deleteCommentAsk'), action: t('delete'))) await send('DELETE', '/cards/${card.id}/comments/${comment['id']}'); }),
        if (!mine && !onPhone) ...safetyActions(context, inner, kind: 'comment', targetId: comment['id'], person: other),
      ])));
    return InkWell(
      onLongPress: menu,
      child: Padding(padding: EdgeInsets.fromLTRB(16, 12, menu == null ? 16 : 2, 4), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Avatar(id: comment['isAi'] == true ? null : comment['authorId'] ?? 'x', name: name, size: 30), const SizedBox(width: 10),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [Text(name, style: context.type.titleSmall), Text('${ago(parseDate(comment['createdAt']))}${comment['editedAt'] == null ? '' : ' · ${t('edited')}'}', style: context.type.bodySmall)]),
          const SizedBox(height: 2), RichBody(comment['body']),
        ])),
        if (menu != null) IconButton(tooltip: '${t('more')}: $name', icon: Icon(LucideIcons.ellipsis, size: 18, color: context.shades.muted), onPressed: menu),
      ])),
    );
  }

  /* ---- files ---------------------------------------------------------------- */
  Widget _files(BuildContext context, CardData card) {
    if (card.files.isEmpty && _uploading.isEmpty) return const SizedBox();
    return Panel(child: Lines([
      for (final name in _uploading) ListTile(leading: const SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 2)), title: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text(t('uploading'))),
      for (final file in card.files) ListTile(
        contentPadding: const EdgeInsets.only(left: 12, right: 2), onTap: () => _open(card, file),
        leading: ClipRRect(borderRadius: BorderRadius.circular(6), child: SizedBox.square(dimension: 44, child: RegExp(r'^image/(png|jpe?g|gif|webp)$').hasMatch(file['mime'])
          ? Image(image: ResizeImage(session.api.picture('$_path/files/${file['id']}'), width: 132), fit: BoxFit.cover, errorBuilder: (_, _, _) => const Icon(LucideIcons.image), excludeFromSemantics: true)
          : ColoredBox(color: context.colors.onSurface.withValues(alpha: .06), child: Icon(file['mime'] == 'application/pdf' ? LucideIcons.fileText : LucideIcons.file, size: 20)))),
        title: Text(file['name'], maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text('${fileSize(file['size'])} · ${ago(parseDate(file['createdAt']))}'),
        trailing: onPhone || file['uploaderId'] == session.userId
          ? IconButton(tooltip: '${t('delete')}: ${file['name']}', icon: Icon(LucideIcons.trash2, size: 18, color: context.shades.muted), onPressed: () => _removeFile(context, card, file))
          : IconButton(tooltip: '${t('more')}: ${file['name']}', icon: Icon(LucideIcons.ellipsis, size: 18, color: context.shades.muted), onPressed: () => sheet<void>(context, title: file['name'], builder: (inner) => Column(children: [
              ListTile(leading: const Icon(LucideIcons.trash2, size: 20), title: Text(t('delete')), onTap: () { Navigator.pop(inner); unawaited(_removeFile(context, card, file)); }),
              ...safetyActions(context, inner, kind: 'file', targetId: file['id'], person: ws.members.where((member) => member.id == file['uploaderId']).map((member) => (id: member.id, name: member.name)).firstOrNull),
            ]))),
      ),
    ]));
  }

  Future<void> _removeFile(BuildContext context, CardData card, Json file) async {
    if (await confirm(context, title: file['name'], text: t('deleteFileAsk'), action: t('delete'))) await send('DELETE', '/cards/${card.id}/files/${file['id']}');
  }

  Future<void> _open(CardData card, Json file) async {
    toast('${t('download')}: ${file['name']}');
    final done = await attempt<Object>(() async {
      // Its own folder per file: the name stays readable and two files with one name do not collide.
      final folder = await Directory('${(await getTemporaryDirectory()).path}/files/${file['id']}').create(recursive: true);
      final target = File('${folder.path}/${(file['name'] as String).replaceAll(RegExp(r'[\\/:*?"<>|]'), '_')}');
      if (!await target.exists() || await target.length() != file['size']) await session.api.download('$_path/files/${file['id']}?download=1', target);
      return target;
    });
    if (done is! File) return;
    messenger.currentState?.hideCurrentSnackBar();
    if ((await OpenFilex.open(done.path, type: file['mime'])).type != ResultType.done) toast(t('cantOpen'));
  }

  Future<void> _attach(BuildContext context, CardData card) async {
    final how = await sheet<int>(context, title: t('addFile'), builder: (context) => Column(children: [
      for (final (i, (icon, name)) in [(LucideIcons.camera, 'takePhoto'), (LucideIcons.images, 'fromGallery'), (LucideIcons.file, 'chooseFile')].indexed) ListTile(leading: Icon(icon, size: 21), title: Text(t(name)), onTap: () => Navigator.pop(context, i)),
    ]));
    if (how == null) return;
    final picked = <XFile>[];
    try {
      if (how == 0) { if (await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 2600, imageQuality: 88) case final shot?) picked.add(shot); }
      if (how == 1) picked.addAll(await ImagePicker().pickMultiImage());
      if (how == 2) picked.addAll((await FilePicker.pickFiles()).map((file) => file.xFile));
    } on PlatformException { toast(t('errors.forbidden')); }
    await Future.wait(picked.map((file) => _upload(card, file)));
  }

  Future<void> _upload(CardData card, XFile file) async {
    final size = await file.length(), here = session;
    if (size > here.maxUpload) return toast('${file.name}: ${t('errors.file_too_large')} (${fileSize(here.maxUpload)})');
    if (size == 0 || !mounted) return;
    setState(() => _uploading.add(file.name));
    try {
      final target = await here.send('POST', '/cards/${card.id}/files', {'name': file.name, 'mime': file.mimeType ?? _mime(file.name), 'size': size});
      await here.api.put(target['url'], file.openRead(), size, (target['headers'] as Map? ?? const {}).cast<String, String>());
      await here.send('POST', '/cards/${card.id}/files/${target['id']}/done', const {});
      await here.resource(_path).refresh();
    } on ApiError catch (error) {
      toast('${file.name}: ${errorText(error)}');
    } finally {
      if (mounted) setState(() => _uploading.remove(file.name));
    }
  }

  static String _mime(String name) => switch (name.split('.').last.toLowerCase()) {
    'jpg' || 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif', 'heic' => 'image/heic', 'pdf' => 'application/pdf', 'mp4' => 'video/mp4', 'txt' => 'text/plain', 'csv' => 'text/csv', 'zip' => 'application/zip',
    'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation', _ => 'application/octet-stream',
  };

  void _menu(BuildContext context, CardData card) => sheet<void>(context, title: card.number > 0 ? '#${card.number}' : card.title, builder: (inner) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    if (!onPhone) ListTile(leading: const Icon(LucideIcons.link, size: 20), title: Text(t('copyLink')), onTap: () async { Navigator.pop(inner); await Clipboard.setData(ClipboardData(text: '${session.account.server.resolve('/ui/w/${ws.id}/c/${card.id}')}')); toast(t('copied')); }),
    if (!card.archived) ListTile(leading: const Icon(LucideIcons.archive, size: 20), title: Text(t('archive')), onTap: () async {
      Navigator.pop(inner);
      if (!await patchCard(card, {'archived': true}, const {})) return;
      navigator.currentState!.pop();
      toast(t('archivedToast'), action: t('undo'), run: () => send('PATCH', '/cards/${card.id}', {'archived': false}));
    }) else ListTile(leading: Icon(LucideIcons.trash2, size: 20, color: context.colors.error), title: Text(t('deleteCard')), onTap: () async {
      Navigator.pop(inner);
      if (await confirm(context, title: t('deleteCard'), text: t('deleteCardAsk'), action: t('delete')) && await send('DELETE', '/cards/${card.id}') != null) navigator.currentState!.pop();
    }),
    Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 16), child: Text(t('createdBy', ws.member(card.createdBy)?.name ?? '?', ago(card.createdAt)), style: context.type.bodySmall)),
  ]));
}

class _Title extends StatelessWidget {
  const _Title(this.card);
  final CardData card;
  @override
  Widget build(BuildContext context) => InkWell(
    onTap: () async { final title = await askText(context, title: t('cardTitle'), start: card.title, max: 300); if (title != null && title != card.title) await patchCard(card, {'title': title}); },
    child: Padding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 2), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (card.labelIds.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 8), child: LabelChips(card.labelIds)),
      Semantics(header: true, child: Text(card.title, style: context.type.headlineSmall)),
    ])),
  );
}

class _Details extends StatelessWidget {
  const _Details(this.card);
  final CardData card;
  @override
  Widget build(BuildContext context) {
    final organization = ws.organization(card.organizationId), contact = ws.contact(card.contactId), phone = contact?.phone ?? organization?.phone;
    final late = ws.column(card.columnId)?.kind == 'normal' && isLate(card);
    Widget row(IconData icon, String label, Widget? value, VoidCallback onTap, {List<Widget> end = const []}) => InkWell(onTap: onTap, child: ConstrainedBox(constraints: const BoxConstraints(minHeight: 52), child: Padding(padding: const EdgeInsets.only(left: 14, right: 4), child: Row(children: [
      Icon(icon, size: 19, color: context.shades.muted), const SizedBox(width: 12),
      Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 9), child: value == null ? Text(label, style: context.type.bodyMedium!.copyWith(color: context.shades.muted)) : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(label, style: context.type.labelSmall!.copyWith(color: context.shades.muted)), const SizedBox(height: 2), value]))),
      ...end,
    ]))));
    Widget clear(Json changes) => IconButton(tooltip: t('remove'), icon: Icon(LucideIcons.x, size: 18, color: context.shades.muted), onPressed: () => patchCard(card, changes));
    final people = [for (final id in card.assigneeIds) ?ws.member(id)?.name];
    return Panel(child: Lines([
      row(LucideIcons.users, t('assignees'), people.isEmpty ? null : Row(children: [Avatars(card.assigneeIds), const SizedBox(width: 6), Expanded(child: Text(people.join(', '), maxLines: 2, overflow: TextOverflow.ellipsis))]), () async { final chosen = await choosePeople(context, card.assigneeIds); if (chosen != null) await chooseFor(card, 'assigneeIds', chosen); }),
      row(LucideIcons.calendarClock, t('dueDate'), card.dueAt == null ? null : Text(dueText(card.dueAt!, card.dueHasTime), style: TextStyle(color: late ? context.colors.error : null, fontWeight: late ? FontWeight.w600 : null)), () async { final due = await chooseDue(context, card.dueAt, card.dueHasTime); if (due != null) await patchCard(card, {'dueAt': due.$1.toUtc().toIso8601String(), 'dueHasTime': due.$2}); }, end: [if (card.dueAt != null) clear({'dueAt': null, 'dueHasTime': false, 'remindMinutes': null})]),
      if (card.dueAt != null) row(LucideIcons.alarmClock, t('reminder'), card.remindMinutes == null ? null : Text(t(reminders[card.remindMinutes] ?? 'reminder')), () async { final chosen = await chooseReminder(context, card.remindMinutes, card.dueHasTime); if (chosen != null) await patchCard(card, {'remindMinutes': chosen.minutes}); }),
      row(LucideIcons.building2, t('organization'), organization == null ? null : Text(organization.name), () async { final id = await chooseOrganization(context); if (id != null) await patchCard(card, {'organizationId': id, 'contactId': null}); }, end: [
        if (organization != null && organization.hasPlace) IconButton(tooltip: '${t('directions')}: ${organization.name}', icon: const Icon(LucideIcons.mapPin, size: 19), onPressed: () => directions(organization)), if (organization != null) clear({'organizationId': null, 'contactId': null}),
      ]),
      if (organization != null) row(LucideIcons.contact, t('contact'), contact == null ? null : Text([contact.name, ?contact.title].join(' · ')), () async { final id = await chooseContact(context, organization.id); if (id != null) await patchCard(card, {'contactId': id}); }, end: [if (phone != null) IconButton(tooltip: '${t('call')}: ${contact?.name ?? organization.name}', icon: const Icon(LucideIcons.phone, size: 19), onPressed: () => call(phone)), if (contact != null) clear({'contactId': null})]),
      row(LucideIcons.tag, t('labels'), card.labelIds.isEmpty ? null : LabelChips(card.labelIds), () async { final chosen = await chooseLabels(context, card.labelIds); if (chosen != null) await chooseFor(card, 'labelIds', chosen); }),
    ]));
  }
}

class _Description extends StatelessWidget {
  const _Description(this.card);
  final CardData card;
  @override
  Widget build(BuildContext context) => Panel(child: InkWell(
    onTap: () => navigator.currentState!.push(MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => _DescriptionEditor(card))),
    child: Padding(padding: const EdgeInsets.all(14), child: card.description.trim().isEmpty ? Text(t('descriptionHint'), style: context.type.bodyMedium!.copyWith(color: context.shades.muted)) : RichBody(card.description)),
  ));
}

class _DescriptionEditor extends StatefulWidget {
  const _DescriptionEditor(this.card);
  final CardData card;
  @override
  State<_DescriptionEditor> createState() => _DescriptionEditorState();
}
class _DescriptionEditorState extends State<_DescriptionEditor> {
  late String _start = widget.card.description;
  late final _text = TextEditingController(text: _start);
  bool _busy = false;
  /// What a colleague saved in the meantime. Both texts stay in view until someone decides.
  String? _theirs;
  @override
  void dispose() { _text.dispose(); super.dispose(); }
  Future<void> _save() async {
    if (_text.text == _start) return Navigator.pop(context);
    setState(() => _busy = true);
    // The text stays here until the server has it.
    var ok = false;
    try {
      await session.send('PATCH', '/cards/${widget.card.id}', {'description': _text.text, 'descriptionWas': _start});
      ok = true;
    } on ApiError catch (error) {
      if (error.code == 'conflict' && error.details?['description'] is String) { _start = _theirs = error.details!['description']; } else { toast(errorText(error)); }
    }
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) { session.patchCard(widget.card.id, {'description': _text.text, 'hasDescription': _text.text.isNotEmpty}); Navigator.pop(context); }
  }
  @override
  Widget build(BuildContext context) => PopScope(
    canPop: _text.text == _start || _theirs != null, onPopInvokedWithResult: (popped, _) { if (!popped && !_busy) _save(); },
    child: Scaffold(
      appBar: AppBar(title: Text(t('description')), actions: [TextButton(onPressed: _busy ? null : _save, child: Text(t(_theirs == null ? 'save' : 'saveMine')))]),
      body: Reading(child: SafeArea(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (_theirs != null) Container(color: context.shades.warning.withValues(alpha: .14), padding: const EdgeInsets.fromLTRB(16, 12, 16, 4), constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * .34), child: SingleChildScrollView(child: Semantics(liveRegion: true, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(t('descriptionConflict'), style: const TextStyle(fontWeight: FontWeight.w600)), const SizedBox(height: 8), Text(t('theirText'), style: context.type.bodySmall), RichBody(_theirs!.isEmpty ? '–' : _theirs!),
          TextButton(onPressed: () => Navigator.pop(context), child: Text(t('useTheirs'))),
        ])))),
        Expanded(child: TextField(controller: _text, autofocus: true, expands: true, maxLines: null, textAlignVertical: TextAlignVertical.top, textCapitalization: TextCapitalization.sentences, onChanged: (_) => setState(() {}), style: context.type.bodyLarge, decoration: InputDecoration(hintText: t('descriptionHint'), filled: false, border: InputBorder.none, enabledBorder: InputBorder.none, focusedBorder: InputBorder.none, contentPadding: const EdgeInsets.all(16)))),
      ]))),
    ),
  );
}

class _Subtasks extends StatefulWidget {
  const _Subtasks(this.card);
  final CardData card;
  @override
  State<_Subtasks> createState() => _SubtasksState();
}
class _SubtasksState extends State<_Subtasks> {
  final _text = TextEditingController();
  final _focus = FocusNode();
  @override
  void dispose() { _text.dispose(); _focus.dispose(); super.dispose(); }
  CardData get card => widget.card;
  final _unsaved = <String>[];
  VoidCallback _show(List<Json> list) => session.patchCard(card.id, {'subtasks': list, 'subtasksTotal': list.length, 'subtasksDone': list.where((item) => item['doneAt'] != null).length});
  Future<void> _add() async {
    final title = _text.text.trim();
    if (title.isEmpty) return _focus.unfocus();
    _text.clear(); _focus.requestFocus();
    await _save(title);
  }
  Future<void> _save(String title) async {
    if (await send('POST', '/cards/${card.id}/subtasks', {'title': title}) == null && mounted) setState(() => _unsaved.add(title));
  }
  Future<void> _toggle(Json item) async {
    final done = item['doneAt'] == null;
    unawaited(HapticFeedback.selectionClick());
    final restore = _show([for (final other in card.subtasks) other['id'] == item['id'] ? {...other, 'doneAt': done ? DateTime.now().toUtc().toIso8601String() : null} : other]);
    if (await send('PATCH', '/cards/${card.id}/subtasks/${item['id']}', {'done': done}) == null) restore();
  }
  @override
  Widget build(BuildContext context) => Panel(child: Column(children: [
    for (final item in card.subtasks) InkWell(
      onTap: () => _toggle(item),
      onLongPress: () => sheet<void>(context, title: item['title'], builder: (inner) => Column(children: [
        ListTile(leading: const Icon(LucideIcons.pencil, size: 20), title: Text(t('edit')), onTap: () async { final title = await askText(inner, title: t('edit'), start: item['title'], max: 300); if (inner.mounted) Navigator.pop(inner); if (title != null) await send('PATCH', '/cards/${card.id}/subtasks/${item['id']}', {'title': title}); }),
        ListTile(leading: const Icon(LucideIcons.trash2, size: 20), title: Text(t('delete')), onTap: () async { Navigator.pop(inner); final restore = _show(card.subtasks.where((other) => other['id'] != item['id']).toList()); if (await send('DELETE', '/cards/${card.id}/subtasks/${item['id']}') == null) restore(); }),
        if (card.subtasks.length > 1) for (final (name, icon, step) in [('moveUp', LucideIcons.arrowUp, -1), ('moveDown', LucideIcons.arrowDown, 2)])
          if (card.subtasks.indexWhere((other) => other['id'] == item['id']) + step case final to when to >= 0 && to <= card.subtasks.length) ListTile(leading: Icon(icon, size: 20), title: Text(t(name)), onTap: () { Navigator.pop(inner); send('PATCH', '/cards/${card.id}/subtasks/${item['id']}', {'beforeId': to < card.subtasks.length ? card.subtasks[to]['id'] : null}); }),
        ListTile(leading: const Icon(LucideIcons.userPlus, size: 20), title: Text(t('assign')), onTap: () async {
          Navigator.pop(inner);
          final id = await sheet<String>(context, title: t('assign'), builder: (last) => Column(children: [
            for (final member in ws.members) ListTile(leading: Avatar(id: member.id, name: member.name), title: Text(member.name), trailing: member.id == item['assigneeId'] ? const Icon(LucideIcons.check, size: 18) : null, onTap: () => Navigator.pop(last, member.id)),
          ]));
          if (id != null) await send('PATCH', '/cards/${card.id}/subtasks/${item['id']}', {'assigneeId': id == item['assigneeId'] ? null : id});
        }),
      ])),
      child: Semantics(checked: item['doneAt'] != null, child: ConstrainedBox(constraints: const BoxConstraints(minHeight: 46), child: Row(children: [
        Padding(padding: const EdgeInsets.symmetric(horizontal: 14), child: Icon(item['doneAt'] != null ? LucideIcons.squareCheck : LucideIcons.square, size: 20, color: item['doneAt'] != null ? context.shades.success : context.shades.muted)),
        Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(item['title'], style: item['doneAt'] != null ? TextStyle(color: context.shades.muted, decoration: TextDecoration.lineThrough) : null))),
        if (ws.member(item['assigneeId']) case final member?) Padding(padding: const EdgeInsets.only(right: 12), child: Avatar(id: member.id, name: member.name, size: 24)),
      ]))),
    ),
    for (final title in _unsaved) Unsaved(title, onRetry: () { setState(() => _unsaved.remove(title)); _save(title); }, onDiscard: () => setState(() => _unsaved.remove(title))),
    TextField(controller: _text, focusNode: _focus, maxLength: 300, textCapitalization: TextCapitalization.sentences, onEditingComplete: _add, decoration: InputDecoration(hintText: t('addSubtask'), counterText: '', filled: false, border: InputBorder.none, enabledBorder: InputBorder.none, focusedBorder: InputBorder.none, prefixIcon: Icon(LucideIcons.plus, size: 20, color: context.shades.muted))),
  ]));
}
