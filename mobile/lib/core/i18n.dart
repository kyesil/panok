import 'strings.g.dart';

/// Wording only the phone app needs; the rest is shared with the web app.
const _own = <String, Map<String, String>>{
  'tr': {
    'server': 'Sunucu', 'serverHint': 'Örneğin panok.firma.example', 'serverBad': 'Geçerli bir sunucu adresi yazın.', 'serverNotPanok': 'Bu adreste Panok bulunamadı.', 'serverDefault': 'Varsayılana dön',
    'accounts': 'Hesaplar', 'addAccount': 'Hesap ekle', 'signedOut': 'Oturum kapalı', 'signOutAsk': 'Bu cihazdaki oturum kapanır ve kayıtlı veriler silinir.',
    'takePhoto': 'Fotoğraf çek', 'fromGallery': 'Galeriden seç', 'chooseFile': 'Dosya seç', 'openWeb': 'Tarayıcıda aç', 'webSettings': 'Yapay zekâ, API anahtarları ve diğer ayarlar', 'offlineShown': 'Bağlantı yok. Kayıtlı son hâl gösteriliyor.',
    'noBoards': 'Henüz pano yok.', 'askNeedsAccount': 'Panok\'a soru sormak için giriş yapın.', 'openFile': 'Aç', 'serverTooOld': 'Bu bölüm için sunucudaki Panok güncellenmeli.',
    'cantOpen': 'Bu dosyayı açacak bir uygulama yok.', 'pushOff': 'Bu sunucuda telefon bildirimleri henüz kurulmamış.', 'pushBlocked': 'Telefon ayarlarından bildirimlere izin verin.', 'who': 'Kim', 'saveDescription': 'Açıklamayı kaydet', 'deleteCommentAsk': 'Yorum herkes için silinir.', 'deleteFileAsk': 'Dosya herkes için silinir.',
    'sendInvite': 'Davet et', 'share': 'Bağlantıyı kopyala', 'boardOf': 'Hangi panoya?', 'show': 'Göster', 'hide': 'Gizle', 'dragHint': 'Taşımak için basılı tutun', 'nextMonthShort': 'Ay',
    'oneYear': '1 yıl', 'phoneName': 'Ben', 'phoneWorkspace': 'Kişisel', 'phoneBoard': 'İşler', 'onThisPhone': 'Bu telefonda', 'withoutAccount': 'Girişsiz kullan', 'withoutAccountHint': 'Kartlar bu telefonda kalır. İstediğiniz zaman giriş yapıp eşitleyebilirsiniz.',
    'signInAndSync': 'Giriş yap ve eşitle', 'signInAndSyncHint': 'Kartlarınız hesabınıza taşınır, diğer cihazlarınızda da görünür.', 'bringsWork': 'Bu telefondaki kartlar hesabınıza ayrı bir çalışma alanı olarak taşınır. Siz davet etmeden kimse göremez.',
    'bringing': 'Kartlarınız hesabınıza taşınıyor', 'arrived': 'Kartlarınız hesabınıza taşındı.', 'cannotMove': 'Kartlar hesaba taşınamadı, bu telefonda duruyor: {0}', 'waitingToSend': '{0} değişiklik bağlantı gelince gönderilecek',
    'lostChange': 'Çevrimdışı yapılan bir değişiklik kaydedilemedi: {0}', 'signOutUnsent': 'Gönderilmemiş {0} değişiklik var. Çıkarsanız silinir.', 'remindersHere': 'Hatırlatmalar yalnızca uygulama açıkken görünür. Telefon bildirimi için giriş yapın.',
    'errors.phone_full': 'Telefonda yer kalmadığı için kaydedilemedi.',
  },
  'en': {
    'server': 'Server', 'serverHint': 'For example panok.company.example', 'serverBad': 'Enter a valid server address.', 'serverNotPanok': 'There is no Panok at this address.', 'serverDefault': 'Use default',
    'accounts': 'Accounts', 'addAccount': 'Add account', 'signedOut': 'Signed out', 'signOutAsk': 'You will be signed out on this device and its saved data will be removed.',
    'takePhoto': 'Take photo', 'fromGallery': 'Choose from gallery', 'chooseFile': 'Choose file', 'openWeb': 'Open in browser', 'webSettings': 'AI, API keys and other settings', 'offlineShown': 'No connection. Showing the last saved version.',
    'noBoards': 'No boards yet.', 'askNeedsAccount': 'Sign in to ask Panok questions.', 'openFile': 'Open', 'serverTooOld': 'Panok on your server needs an update for this part.',
    'cantOpen': 'No app can open this file.', 'pushOff': 'Phone notifications are not set up on this server yet.', 'pushBlocked': 'Allow notifications in your phone settings.', 'who': 'Who', 'saveDescription': 'Save description', 'deleteCommentAsk': 'The comment is deleted for everyone.', 'deleteFileAsk': 'The file is deleted for everyone.',
    'sendInvite': 'Invite', 'share': 'Copy link', 'boardOf': 'Which board?', 'show': 'Show', 'hide': 'Hide', 'dragHint': 'Hold to move', 'nextMonthShort': 'Month',
    'oneYear': '1 year', 'phoneName': 'Me', 'phoneWorkspace': 'Personal', 'phoneBoard': 'Work', 'onThisPhone': 'On this phone', 'withoutAccount': 'Use without an account', 'withoutAccountHint': 'Cards stay on this phone. You can sign in and sync whenever you like.',
    'signInAndSync': 'Sign in and sync', 'signInAndSyncHint': 'Your cards move to your account and appear on your other devices.', 'bringsWork': 'The cards on this phone move to your account as a workspace of their own. Nobody sees them unless you invite them.',
    'bringing': 'Moving your cards to your account', 'arrived': 'Your cards are in your account now.', 'cannotMove': 'The cards could not be moved and stay on this phone: {0}', 'waitingToSend': 'Changes to send when you are online: {0}',
    'lostChange': 'A change made offline could not be saved: {0}', 'signOutUnsent': 'Changes not sent yet: {0}. Signing out deletes them.', 'remindersHere': 'Reminders only appear while the app is open. Sign in to get phone notifications.',
    'errors.phone_full': 'There is no space left on this phone, so this was not saved.',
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
