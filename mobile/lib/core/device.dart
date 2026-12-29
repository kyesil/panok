import 'dart:io';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:flutter/foundation.dart';

import 'api.dart';

/// Tells the server what this phone is, so its owner can recognise it in their list of devices. The make, model and system version; never the name they gave it.
Future<void> introduceDevice() async {
  try {
    final about = DeviceInfoPlugin();
    if (Platform.isAndroid) {
      final info = await about.androidInfo, make = info.manufacturer.trim(), model = info.model.trim();
      final named = model.toLowerCase().startsWith(make.toLowerCase()) ? model : '$make $model';
      Api.device = deviceAgent(named.isEmpty ? 'Android' : '${named[0].toUpperCase()}${named.substring(1)}', 'Android ${info.version.release}');
    } else if (Platform.isIOS) {
      final info = await about.iosInfo;
      Api.device = deviceAgent(info.modelName, '${info.systemName} ${info.systemVersion}');
    }
  } catch (error) {
    // Without a name the server calls it a phone.
    debugPrint('[device] $error');
  }
}

/// What the server reads the name from. A header carries plain letters only.
String deviceAgent(String model, String system) {
  String plain(String text) => text.replaceAll(RegExp(r'[^\x20-\x7e]|[();]'), ' ').replaceAll(RegExp(r'\s+'), ' ').trim();
  return 'Panok/1 (${plain(model)}; ${plain(system)})';
}
