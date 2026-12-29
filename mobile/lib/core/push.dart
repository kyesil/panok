import 'dart:async';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

import 'i18n.dart';
import 'session.dart';

/// Phone notifications through Firebase. Built without the Firebase values, the app works the same and only shows news while it is open.
///
///   flutter build apk --dart-define-from-file=firebase.json
abstract final class Push {
  static const _project = String.fromEnvironment('FIREBASE_PROJECT_ID'), _sender = String.fromEnvironment('FIREBASE_SENDER_ID');
  static const _androidKey = String.fromEnvironment('FIREBASE_ANDROID_API_KEY'), _androidApp = String.fromEnvironment('FIREBASE_ANDROID_APP_ID');
  static const _iosKey = String.fromEnvironment('FIREBASE_IOS_API_KEY'), _iosApp = String.fromEnvironment('FIREBASE_IOS_APP_ID');
  static String get _key => Platform.isIOS ? _iosKey : _androidKey;
  static String get _app => Platform.isIOS ? _iosApp : _androidApp;
  static bool get available => _project.isNotEmpty && _key.isNotEmpty && _app.isNotEmpty;
  static bool _started = false;
  static Session? _registered;
  static DateTime? _failed;

  /// [onOpen] gets the data of a notification someone tapped, including the one that started the app.
  static Future<void> start(void Function(Map<String, dynamic> data) onOpen) async {
    if (!available) return;
    try {
      await Firebase.initializeApp(options: FirebaseOptions(apiKey: _key, appId: _app, messagingSenderId: _sender, projectId: _project, iosBundleId: 'dev.yesil.panok'));
      _started = true;
      FirebaseMessaging.onMessageOpenedApp.listen((message) => onOpen(message.data));
      final first = await FirebaseMessaging.instance.getInitialMessage();
      if (first != null) onOpen(first.data);
      // The server sends to tokens, not installation IDs, which newer Firebase clients also offer.
      // ignore: deprecated_member_use
      FirebaseMessaging.instance.onTokenRefresh.listen((token) { final session = _registered; if (session != null) unawaited(_tell(session, token)); });
    } on Exception catch (error) {
      debugPrint('[push] $error');
    }
  }

  static Future<bool> ask() async => available && (await FirebaseMessaging.instance.requestPermission()).authorizationStatus != AuthorizationStatus.denied;

  /// Tells the server where to reach the person now using this phone.
  static Future<void> register(Session session) async {
    if (!_started || !session.pushReady || identical(_registered, session) || session.prefs['pushNotifications'] == false) return;
    // Some networks block Firebase; try again now and then, not on every change.
    if (_failed case final at? when DateTime.now().difference(at) < const Duration(minutes: 5)) return;
    _registered = session;
    try {
      if (!await ask()) return;
      // ignore: deprecated_member_use
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null) await _tell(session, token);
    } on Exception catch (error) {
      _registered = null;
      _failed = DateTime.now();
      debugPrint('[push] $error');
    }
  }

  static Future<void> _tell(Session session, String token) => session.api.call('POST', '/me/devices', body: {'token': token, 'platform': Platform.isIOS ? 'ios' : 'android', 'locale': language}).then((_) {}, onError: (_) {});
}
