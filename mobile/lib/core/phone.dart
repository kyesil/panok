import 'dart:async';
import 'dart:io';

import 'package:flutter/painting.dart';

import 'api.dart';
import 'book.dart';
import 'disk.dart';
import 'i18n.dart';
import 'models.dart';

/// Stands where the server would, for someone who has not signed in: answers from this phone and keeps everything here.
class PhoneApi extends Api {
  PhoneApi._(this.book, this._folder, {this.joining, this.imported = false}) : super(address);
  /// Never asked for anything; ".invalid" can never be a real host.
  static final address = Uri.parse('https://phone.invalid');

  final Book book;
  final Directory _folder;
  late final _saved = JsonFile(File('${_folder.path}/book.json'));
  /// The account this work is on its way to, once its owner has signed in; [imported] when only files are left to send.
  String? joining;
  bool imported;
  final _announced = <String, Json>{};

  static Future<PhoneApi?> open() async {
    final folder = await phoneFolder(), json = await readJson(File('${folder.path}/book.json'));
    return json is Json ? PhoneApi._(Book.from(json['book']), folder, joining: json['joining'], imported: json['imported'] == true) : null;
  }
  static Future<PhoneApi> create() async {
    final made = PhoneApi._(Book.fresh(userId: newId(), name: t('phoneName')), await phoneFolder());
    await made._save();
    return made;
  }

  String get userId => book.me['id'];
  Future<void> _save() async {
    try {
      await _saved.write(() => {'book': book.toJson(), 'joining': joining, 'imported': imported});
    } on FileSystemException {
      throw const ApiError('phone_full', 507);
    }
  }
  Future<void> join(String? account, {bool imported = false}) { joining = account; this.imported = imported; return _save(); }
  Future<void> destroy() async { if (await _folder.exists()) await _folder.delete(recursive: true); }

  File _blob(String id) => File('${_folder.path}/files/$id');
  /// Files that have not reached the account yet.
  Future<List<({String? card, Json file, File blob})>> unsent() async => [
    for (final file in book.files) if (await _blob(file['id']).exists()) (card: null, file: file, blob: _blob(file['id'])),
    for (final card in book.cards) for (final file in (card['files'] as List).cast<Json>()) if (await _blob(file['id']).exists()) (card: card['id'] as String, file: file, blob: _blob(file['id'])),
  ];

  @override
  bool fromServer(Object? answer) => false;
  @override
  ImageProvider picture(String path) => FileImage(_blob(Uri.parse(path).pathSegments.last));

  @override
  Future<dynamic> call(String method, String path, {Object? body, Duration timeout = Duration.zero}) async {
    final parts = Uri.parse(path).pathSegments, input = (body as Map?)?.cast<String, dynamic>() ?? const <String, dynamic>{};
    // /w/<id>[/cards/<card>]/files[/<file>[/done]]: announced, then written, then shown.
    final at = parts.length > 2 && parts[2] == 'files' ? 2 : parts.length > 4 && parts[4] == 'files' ? 4 : null;
    if (at != null) {
      if (method == 'POST' && parts.length == at + 1) {
        final id = newId();
        _announced[id] = {...input, 'id': id};
        return {'id': id, 'url': id, 'headers': const <String, String>{}};
      }
      if (method == 'POST') {
        final file = _announced.remove(parts[at + 1]), blob = _blob(parts[at + 1]);
        if (file == null || !await blob.exists() || await blob.length() != file['size']) throw const ApiError('upload_incomplete', 400);
        book.call('POST', '/${parts.take(at + 1).join('/')}', file);
        await _save();
        return {'ok': true};
      }
    }
    final gone = method != 'DELETE' ? const <String>[] : at != null && parts.length == at + 2 ? [parts[at + 1]] : parts.length == 4 && parts[2] == 'cards'
      ? [for (final card in book.cards.where((card) => card['id'] == parts[3])) for (final file in card['files'] as List) file['id'] as String] : const <String>[];
    final answer = book.call(method, path, body);
    if (method != 'GET' || book.reminded) { book.reminded = false; await _save(); }
    for (final id in gone) { try { await _blob(id).delete(); } on FileSystemException {/* Already gone. */} }
    return answer;
  }

  @override
  Future<void> put(String target, Stream<List<int>> bytes, int length, Map<String, String> extra) async {
    final blob = _blob(target);
    try {
      await blob.parent.create(recursive: true);
      await bytes.pipe(blob.openWrite());
    } on FileSystemException {
      try { await blob.delete(); } on FileSystemException {/* Nothing was written. */}
      throw const ApiError('phone_full', 507);
    }
  }

  @override
  Future<void> download(String path, File to) async {
    try { await _blob(Uri.parse(path).pathSegments.last).copy(to.path); } on FileSystemException { throw const ApiError('not_found', 404); }
  }
}
