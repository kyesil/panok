import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';
import 'package:http/http.dart' as http;

/// A card's id is chosen here and kept while trying to save it, so trying again never makes a second one.
String newId() {
  final random = Random.secure(), bytes = [for (var i = 0; i < 16; i++) random.nextInt(256)];
  bytes[6] = bytes[6] & 0x0f | 0x40;
  bytes[8] = bytes[8] & 0x3f | 0x80;
  final hex = [for (final byte in bytes) byte.toRadixString(16).padLeft(2, '0')].join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}

class ApiError implements Exception {
  const ApiError(this.code, this.status, [this.details]);
  final String code;
  final int status;
  /// On a conflict: what the server has now.
  final Map<String, dynamic>? details;
  @override
  String toString() => 'ApiError($code, $status)';
}

const defaultServer = String.fromEnvironment('PANOK_SERVER', defaultValue: 'https://panok.ewaverim.com');

/// Turns what someone typed ("panok.firma.example", "192.168.1.20:4321") into a server address, or null when it cannot be one.
/// Plain http carries passwords in the clear, so it is only accepted for addresses that never leave the local network.
Uri? parseServer(String input) {
  var text = input.trim();
  if (text.isEmpty) return null;
  final hostOnly = text.replaceFirst(RegExp(r'^[a-z]+://', caseSensitive: false), '').split(RegExp('[/:?#]')).first.toLowerCase();
  final local = hostOnly == 'localhost' || hostOnly.endsWith('.local') ||
      RegExp(r'^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$').hasMatch(hostOnly);
  if (!text.contains('://')) text = '${local ? 'http' : 'https'}://$text';
  final uri = Uri.tryParse(text);
  if (uri == null || uri.host.isEmpty || uri.userInfo.isNotEmpty || !RegExp(r'^[\w.-]+$').hasMatch(uri.host)) return null;
  if (uri.scheme != 'https' && !(uri.scheme == 'http' && local)) return null;
  return Uri(scheme: uri.scheme, host: uri.host.toLowerCase(), port: uri.hasPort ? uri.port : null);
}

class Api {
  Api(this.server, [this.token]);
  final Uri server;
  final String? token;
  final http.Client _client = http.Client();
  String locale = 'tr';
  /// What this phone calls itself to the server.
  static String? device;

  /// Changes made without a connection that the server does not have yet.
  final waiting = ValueNotifier(0);
  /// Called when one of them turned out to be impossible, because of what others did meanwhile.
  void Function(ApiError why)? onLost;
  /// Whether an answer is the server's own word, and so worth keeping as a saved copy.
  bool fromServer(Object? answer) => true;
  ImageProvider picture(String path) => NetworkImage('${url(path)}', headers: headers);

  Uri url(String path) => server.resolve('/api$path');
  Map<String, String> get headers => {'accept-language': locale, 'user-agent': ?device, if (token != null) 'authorization': 'Bearer $token'};

  Future<dynamic> call(String method, String path, {Object? body, Duration timeout = const Duration(seconds: 20)}) async {
    final request = http.Request(method, url(path))..headers.addAll(headers);
    if (body != null) {
      request.headers['content-type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http.Response response;
    try {
      response = await http.Response.fromStream(await _client.send(request)).timeout(timeout);
    } on Exception {
      throw const ApiError('offline', 0);
    }
    dynamic data;
    try {
      data = jsonDecode(utf8.decode(response.bodyBytes));
    } on FormatException {
      data = null;
    }
    if (response.statusCode >= 400) {
      final error = data is Map ? data['error'] : null;
      throw ApiError(error is Map ? '${error['code']}' : 'server_error', response.statusCode, error is Map && error['details'] is Map ? (error['details'] as Map).cast<String, dynamic>() : null);
    }
    // A captive portal or a wrong host answers with a web page, not with our JSON.
    if (data == null) throw const ApiError('server_error', 0);
    return data;
  }

  Future<dynamic> get(String path) => call('GET', path);

  /// Sends a file where the server said to. Our own token only ever goes to our own server.
  Future<void> put(String target, Stream<List<int>> bytes, int length, Map<String, String> extra) async {
    final uri = server.resolve(target);
    final request = http.StreamedRequest('PUT', uri)
      ..contentLength = length
      ..headers.addAll({...extra, if (uri.origin == server.origin && token != null) 'authorization': 'Bearer $token'});
    try {
      final sending = _client.send(request);
      await request.sink.addStream(bytes);
      unawaited(request.sink.close());
      final response = await sending.timeout(const Duration(minutes: 10));
      await response.stream.drain<void>();
      if (response.statusCode >= 300) throw ApiError('upload_incomplete', response.statusCode);
    } on ApiError {
      rethrow;
    } on Exception {
      throw const ApiError('upload_incomplete', 0);
    }
  }

  Future<void> download(String path, File to) async {
    try {
      final response = await _client.send(http.Request('GET', url(path))..headers.addAll(headers));
      if (response.statusCode >= 300) throw ApiError('not_found', response.statusCode);
      await response.stream.pipe(to.openWrite());
    } on ApiError {
      rethrow;
    } on Exception {
      throw const ApiError('offline', 0);
    }
  }

  void close() => _client.close();
}
