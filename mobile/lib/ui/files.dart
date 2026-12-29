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
import 'filter.dart';
import 'home.dart';
import 'safety.dart';
import 'shell.dart';

/// Every file of the workspace: those on cards, and those added here.
class FilesView extends StatefulWidget {
  const FilesView({super.key});
  @override
  State<FilesView> createState() => _FilesViewState();
}

class _FilesViewState extends State<FilesView> {
  final _text = TextEditingController();
  Timer? _wait;
  String _query = '', _kind = '';
  int _limit = 60;
  @override
  void dispose() { _wait?.cancel(); _text.dispose(); super.dispose(); }
  String get _path => '${session.base}/files?limit=$_limit${_kind.isEmpty ? '' : '&kind=$_kind'}${_query.isEmpty ? '' : '&q=${Uri.encodeQueryComponent(_query)}'}';

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Head(t('files')),
    Padding(padding: const EdgeInsets.fromLTRB(8, 2, 8, 2), child: TextField(
      controller: _text, textInputAction: TextInputAction.search, maxLength: 200, decoration: InputDecoration(hintText: t('findFiles'), counterText: '', prefixIcon: const Icon(LucideIcons.search, size: 19), suffixIcon: _text.text.isEmpty ? null : IconButton(tooltip: t('remove'), icon: const Icon(LucideIcons.x, size: 18), onPressed: () { _wait?.cancel(); _text.clear(); setState(() => _query = ''); })),
      onChanged: (value) { setState(() {}); _wait?.cancel(); _wait = Timer(const Duration(milliseconds: 260), () { if (mounted) setState(() { _query = value.trim(); _limit = 60; }); }); },
    )),
    SizedBox(height: 48, child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 8), children: [
      for (final (key, name) in [('', 'filesAll'), ('image', 'filesImages'), ('document', 'filesDocuments'), ('other', 'filesOther')]) Padding(padding: const EdgeInsets.only(right: 4), child: Pick(t(name), on: _kind == key, onTap: () => setState(() { _kind = key; _limit = 60; }))),
    ])),
    Expanded(child: ValueListenableBuilder(valueListenable: _uploads, builder: (context, going, _) => Watch(_path, builder: (context, data, item) {
      final files = (data['files'] as List).cast<Json>().map(FileData.new).toList(), names = [for (final one in going) if (one.place == '${session.base}/files') one.name];
      return RefreshIndicator(onRefresh: item.refresh, child: ListView(padding: const EdgeInsets.only(top: 2, bottom: 76), children: [
        if (item.error != null) OfflineNote(item.error!),
        if (names.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 4), child: Panel(child: Lines([for (final name in names) UploadRow(name)]))),
        if (files.isEmpty && names.isEmpty) _query.isEmpty && _kind.isEmpty ? Empty(t('filesEmpty'), hint: t('filesEmptyHint'), action: t('addFile'), onAction: () => addFiles(context)) : Empty(t('filesNone')),
        if (files.isNotEmpty) Panel(child: Lines([for (final file in files) _row(context, file)])),
        if (files.length < (data['total'] as int) && _limit < 1000) Padding(padding: const EdgeInsets.all(6), child: OutlinedButton(onPressed: () => setState(() => _limit = (_limit + 120).clamp(0, 1000)), child: Text(t('showMore')))),
      ]));
    }))),
  ]);

  Widget _row(BuildContext context, FileData file) {
    final path = '${session.base}/files/${file.id}', by = ws.member(file.uploaderId), board = ws.board(file.boardId);
    Future<void> menu() => sheet<void>(context, title: file.name, builder: (inner) => Column(children: [
      if (file.cardId != null) ListTile(leading: const Icon(LucideIcons.layers, size: 20), title: Text(file.cardTitle ?? ''), subtitle: board == null ? null : Text(board.name), onTap: () { Navigator.pop(inner); openCard(file.cardId!); }),
      ListTile(leading: const Icon(LucideIcons.download, size: 20), title: Text(t('openFile')), onTap: () { Navigator.pop(inner); unawaited(openFile(path, id: file.id, name: file.name, mime: file.mime, size: file.size)); }),
      ListTile(leading: const Icon(LucideIcons.trash2, size: 20), title: Text(t('delete')), onTap: () async { Navigator.pop(inner); if (await confirm(context, title: file.name, text: t('deleteFileAsk'), action: t('delete')) && await send('DELETE', '/files/${file.id}') != null) unawaited(session.invalidate((path) => path.startsWith('${session.base}/files'))); }),
      if (!onPhone && file.uploaderId != session.userId) ...safetyActions(context, inner, kind: 'file', targetId: file.id, person: by == null ? null : (id: by.id, name: by.name)),
    ]));
    return InkWell(
      onTap: () => openFile(path, id: file.id, name: file.name, mime: file.mime, size: file.size), onLongPress: menu,
      child: Padding(padding: const EdgeInsets.fromLTRB(6, 4, 2, 4), child: Row(children: [
        FileThumb(path, mime: file.mime), const SizedBox(width: 6),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(file.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.titleSmall!.copyWith(fontWeight: FontWeight.w500)),
          if (_query.isNotEmpty && file.glimpse != null) Text('…${file.glimpse}…', maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.bodySmall!.copyWith(color: context.colors.onSurface)),
          Row(children: [
            if (board != null) Container(width: 8, height: 8, margin: const EdgeInsets.only(right: 3), decoration: BoxDecoration(color: context.hue(board.color).dot, borderRadius: BorderRadius.circular(3))),
            Flexible(child: Text(file.cardId == null ? t('noCardFile') : file.cardTitle ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall)),
          ]),
          Text([?by?.name.split(' ').first, fileSize(file.size), ago(file.createdAt)].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall),
        ])),
        IconButton(tooltip: '${t('more')}: ${file.name}', icon: Icon(LucideIcons.ellipsis, size: 18, color: context.shades.muted), onPressed: menu),
      ])),
    );
  }
}

/* ---- adding and opening, on a card and here --------------------------------- */
typedef Upload = ({String place, String name});
/// What is on its way. It goes on when the screen that started it is left.
final _uploads = ValueNotifier<List<Upload>>(const []);
ValueNotifier<List<Upload>> get uploads => _uploads;

class UploadRow extends StatelessWidget {
  const UploadRow(this.name, {super.key});
  final String name;
  @override
  Widget build(BuildContext context) => ListTile(leading: const SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 2)), title: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text(t('uploading')));
}

/// A picture, or a sign for what it is.
class FileThumb extends StatelessWidget {
  const FileThumb(this.path, {super.key, required this.mime});
  final String path, mime;
  @override
  Widget build(BuildContext context) => ClipRRect(borderRadius: BorderRadius.circular(6), child: SizedBox.square(dimension: 44, child: RegExp(r'^image/(png|jpe?g|gif|webp)$').hasMatch(mime)
    ? Image(image: ResizeImage(session.api.picture(path), width: 132), fit: BoxFit.cover, errorBuilder: (_, _, _) => const Icon(LucideIcons.image), excludeFromSemantics: true)
    : ColoredBox(color: context.colors.onSurface.withValues(alpha: .06), child: Icon(mime == 'application/pdf' ? LucideIcons.fileText : LucideIcons.file, size: 20))));
}

Future<void> openFile(String path, {required String id, required String name, required String mime, required int size}) async {
  toast('${t('download')}: $name');
  final done = await attempt<Object>(() async {
    // Its own folder per file: the name stays readable and two files with one name do not collide.
    final folder = await Directory('${(await getTemporaryDirectory()).path}/files/$id').create(recursive: true);
    final target = File('${folder.path}/${name.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_')}');
    if (!await target.exists() || await target.length() != size) await session.api.download('$path?download=1', target);
    return target;
  });
  if (done is! File) return;
  messenger.currentState?.hideCurrentSnackBar();
  if ((await OpenFilex.open(done.path, type: mime)).type != ResultType.done) toast(t('cantOpen'));
}

/// Asks where from, then sends. [card] is where they belong; without one they are only in the workspace.
Future<void> addFiles(BuildContext context, {String? card}) async {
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
  await Future.wait(picked.map((file) => _upload(card == null ? '/files' : '/cards/$card/files', file)));
}

Future<void> _upload(String to, XFile file) async {
  final size = await file.length(), here = session, base = here.base;
  if (size > here.maxUpload) return toast('${file.name}: ${t('errors.file_too_large')} (${fileSize(here.maxUpload)})');
  if (size == 0) return;
  final Upload going = (place: '$base$to', name: file.name);
  _uploads.value = [..._uploads.value, going];
  try {
    final target = await here.send('POST', to, {'name': file.name, 'mime': file.mimeType ?? _mime(file.name), 'size': size});
    await here.api.put(target['url'], file.openRead(), size, (target['headers'] as Map? ?? const {}).cast<String, String>());
    await here.send('POST', '$to/${target['id']}/done', const {});
    await here.invalidate((path) => path.startsWith('$base/files') || '$base$to' == '$path/files');
  } on ApiError catch (error) {
    toast('${file.name}: ${errorText(error)}');
  } finally {
    final left = [..._uploads.value];
    left.remove(going);
    _uploads.value = left;
  }
}

String _mime(String name) => switch (name.split('.').last.toLowerCase()) {
  'jpg' || 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif', 'heic' => 'image/heic', 'pdf' => 'application/pdf', 'mp4' => 'video/mp4', 'txt' => 'text/plain', 'csv' => 'text/csv', 'zip' => 'application/zip',
  'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation', _ => 'application/octet-stream',
};
