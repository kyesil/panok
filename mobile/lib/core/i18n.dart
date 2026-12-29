import 'strings.g.dart';

/// Wording only the phone app needs; the rest is shared with the web app.
const _own = <String, Map<String, String>>{
  'tr': {
    'server': 'Sunucu', 'serverHint': 'Örneğin panok.firma.com', 'serverBad': 'Geçerli bir sunucu adresi yazın.', 'serverNotPanok': 'Bu adreste Panok bulunamadı.', 'serverDefault': 'Varsayılana dön',
    'accounts': 'Hesaplar', 'addAccount': 'Hesap ekle', 'signedOut': 'Oturum kapalı', 'signOutAsk': 'Bu cihazdaki oturum kapanır ve kayıtlı veriler silinir.',
    'takePhoto': 'Fotoğraf çek', 'fromGallery': 'Galeriden seç', 'chooseFile': 'Dosya seç', 'openWeb': 'Tarayıcıda aç', 'webSettings': 'Yapay zekâ, API anahtarları ve diğer ayarlar', 'offlineShown': 'Bağlantı yok. Kayıtlı son hâl gösteriliyor.',
    'cantOpen': 'Bu dosyayı açacak bir uygulama yok.', 'pushOff': 'Bu sunucuda telefon bildirimleri henüz kurulmamış.', 'pushBlocked': 'Telefon ayarlarından bildirimlere izin verin.', 'who': 'Kim', 'saveDescription': 'Açıklamayı kaydet', 'deleteCommentAsk': 'Yorum herkes için silinir.', 'deleteFileAsk': 'Dosya herkes için silinir.',
    'sendInvite': 'Davet et', 'share': 'Bağlantıyı kopyala', 'boardOf': 'Hangi panoya?', 'show': 'Göster', 'hide': 'Gizle', 'dragHint': 'Taşımak için basılı tutun', 'nextMonthShort': 'Ay',
  },
  'en': {
    'server': 'Server', 'serverHint': 'For example panok.company.com', 'serverBad': 'Enter a valid server address.', 'serverNotPanok': 'There is no Panok at this address.', 'serverDefault': 'Use default',
    'accounts': 'Accounts', 'addAccount': 'Add account', 'signedOut': 'Signed out', 'signOutAsk': 'You will be signed out on this device and its saved data will be removed.',
    'takePhoto': 'Take photo', 'fromGallery': 'Choose from gallery', 'chooseFile': 'Choose file', 'openWeb': 'Open in browser', 'webSettings': 'AI, API keys and other settings', 'offlineShown': 'No connection. Showing the last saved version.',
    'cantOpen': 'No app can open this file.', 'pushOff': 'Phone notifications are not set up on this server yet.', 'pushBlocked': 'Allow notifications in your phone settings.', 'who': 'Who', 'saveDescription': 'Save description', 'deleteCommentAsk': 'The comment is deleted for everyone.', 'deleteFileAsk': 'The file is deleted for everyone.',
    'sendInvite': 'Invite', 'share': 'Copy link', 'boardOf': 'Which board?', 'show': 'Show', 'hide': 'Hide', 'dragHint': 'Hold to move', 'nextMonthShort': 'Month',
  },
};

String language = 'tr';

/// The wording for [key] in the current language. A test checks that every key used in the app exists.
String t(String key, [Object? a, Object? b]) {
  final text = _own[language]![key] ?? webStrings[language]![key] ?? key;
  return text.replaceAll('{0}', '${a ?? ''}').replaceAll('{1}', '${b ?? ''}');
}
bool hasText(String key) => _own.values.every((map) => map.containsKey(key)) || webStrings.values.every((map) => map.containsKey(key));
String countText(int n) => language == 'en' && n == 1 ? '1 card' : t('count', n);
bool get turkish => language == 'tr';

/// Case and accents aside, the way Turkish readers type in a search box.
String fold(String text) {
  const from = 'İIıŞşĞğÜüÖöÇçÂâÎîÛûÉé', to = 'iiissgguuooccaaiiuuee';
  final out = StringBuffer();
  for (final char in text.split('')) {
    final at = from.indexOf(char);
    out.write(at < 0 ? char.toLowerCase() : to[at]);
  }
  return out.toString();
}

String initials(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((part) => part.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  String up(String part) { final first = String.fromCharCode(part.runes.first); return first == 'i' && turkish ? 'İ' : first.toUpperCase(); }
  return parts.length == 1 ? up(parts.first) : up(parts.first) + up(parts.last);
}
