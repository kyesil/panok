import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

/// What the app keeps on the phone. Both folders lie in the app's own storage, which other apps cannot read.
Future<Directory> _root(String name) async => Directory('${(await getApplicationSupportDirectory()).path}/$name');

/// Copies of what a server said. Named after server and person, so one account can never read another's.
Future<Directory> savedFolder(String account) async => Directory('${(await _root('saved')).path}/${base64Url.encode(utf8.encode(account)).replaceAll('=', '')}');

/// Work that exists nowhere else, one folder per workspace.
Future<Directory> phoneFolder() => _root('phone');

String fileName(String path) => '${path.replaceAll(RegExp('[^a-zA-Z0-9-]'), '_')}.json';

Future<dynamic> readJson(File file) async {
  try { return jsonDecode(await file.readAsString()); } catch (_) { return null; }
}

/// Written next to the old one and then put in its place, so a crash in between leaves the old one whole.
Future<void> writeJson(File file, dynamic data) async {
  final text = jsonEncode(data);
  await file.parent.create(recursive: true);
  final part = File('${file.path}.part');
  await part.writeAsString(text, flush: true);
  await part.rename(file.path);
}

/// One file written from several places: the writes wait for each other, and the last one holds the latest state.
class JsonFile {
  JsonFile(this.file);
  final File file;
  Future<void> _last = Future.value();
  Future<void> write(Object Function() data) {
    final next = _last.then((_) => writeJson(file, data()));
    _last = next.then((_) {}, onError: (_) {});
    return next;
  }
}
