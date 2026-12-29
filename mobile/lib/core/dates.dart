import 'i18n.dart';
import 'models.dart';

const _months = {'tr': ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'], 'en': ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']};
const _shortMonths = {'tr': ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'], 'en': ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']};
const _days = {'tr': ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'], 'en': ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']};
List<String> get shortDays => turkish ? const ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] : const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

DateTime dayOf(DateTime date) => DateTime(date.year, date.month, date.day);
/// Whole calendar days from today, whatever the clocks did in between.
int dayDistance(DateTime date) => DateTime.utc(date.year, date.month, date.day).difference(DateTime.utc(DateTime.now().year, DateTime.now().month, DateTime.now().day)).inDays;
bool sameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;
String clock(DateTime date) => '${'${date.hour}'.padLeft(2, '0')}:${'${date.minute}'.padLeft(2, '0')}';
String monthYear(DateTime date) => '${_months[language]![date.month - 1]} ${date.year}';
String shortDate(DateTime date) => '${date.day} ${_shortMonths[language]![date.month - 1]}${date.year == DateTime.now().year ? '' : ' ${date.year}'}';
String longDay(DateTime date) => '${date.day} ${_months[language]![date.month - 1]} ${_days[language]![date.weekday - 1]}';

/// A job with only a date is late once that day is over; one with a time, the minute it passes.
bool isLate(CardData card) {
  final due = card.dueAt;
  return due != null && (card.dueHasTime ? due.isBefore(DateTime.now()) : dayDistance(due) < 0);
}
String dueText(DateTime due, bool hasTime) {
  final days = dayDistance(due);
  final time = hasTime ? ' ${clock(due)}' : '';
  final near = switch (days) { 0 => t('today'), 1 => t('tomorrow'), -1 => t('yesterday'), _ => null };
  if (near != null) return near + time;
  return (days > 1 && days < 7 ? _days[language]![due.weekday - 1] : shortDate(due)) + time;
}
String ago(DateTime date) {
  final past = DateTime.now().difference(date);
  if (past.inMinutes < 1) return turkish ? 'şimdi' : 'now';
  if (past.inHours < 1) return turkish ? '${past.inMinutes} dk. önce' : '${past.inMinutes} min ago';
  if (past.inDays < 1) return turkish ? '${past.inHours} sa. önce' : '${past.inHours} hr ago';
  if (past.inDays < 7) return past.inDays == 1 ? t('yesterday').toLowerCase() : turkish ? '${past.inDays} gün önce' : '${past.inDays} days ago';
  return shortDate(date);
}
String fileSize(int bytes) {
  if (bytes < 1000) return '$bytes B';
  final text = bytes < 1e6 ? (bytes / 1e3).toStringAsFixed(bytes < 1e4 ? 1 : 0) : (bytes / 1e6).toStringAsFixed(1);
  return '${turkish ? text.replaceAll('.', ',') : text} ${bytes < 1e6 ? 'kB' : 'MB'}';
}

String _when(Object? value, Object? hasTime) { final date = parseDate('$value'); return shortDate(date) + (hasTime == true ? ' ${clock(date)}' : ''); }

/// What happened, without the actor. Mirrors web/src/lib/describe.ts.
String describeActivity(String type, Json d) {
  final people = (d['names'] as List?)?.join(', ') ?? '';
  final tr = turkish;
  return switch (type) {
    'card.created' => tr ? 'kartı oluşturdu' : 'created the card',
    'card.moved' => tr ? 'kartı taşıdı: ${d['fromName']} → ${d['toName']}' : 'moved ${d['fromName']} → ${d['toName']}',
    'card.completed' => tr ? 'işi bitirdi (${d['toName']})' : 'finished the job (${d['toName']})',
    'card.reopened' => tr ? 'işi yeniden açtı (${d['toName']})' : 'reopened the job (${d['toName']})',
    'card.renamed' => tr ? 'adını “${d['to']}” yaptı' : 'renamed it “${d['to']}”',
    'card.described' => tr ? 'açıklamayı güncelledi' : 'updated the description',
    'card.due' => d['dueAt'] == null ? (tr ? 'tarihi kaldırdı' : 'removed the date') : (tr ? 'tarihi ${_when(d['dueAt'], d['hasTime'])} yaptı' : 'set the date to ${_when(d['dueAt'], d['hasTime'])}'),
    'card.organization' => d['name'] == null ? (tr ? 'kurumu kaldırdı' : 'removed the institution') : (tr ? 'kurumu ${d['name']} yaptı' : 'set the institution to ${d['name']}'),
    'card.archived' => tr ? 'kartı arşivledi' : 'archived the card',
    'card.restored' => tr ? 'kartı arşivden çıkardı' : 'restored the card',
    'card.assigned' => tr ? 'atadı: $people' : 'assigned $people',
    'card.unassigned' => tr ? 'atamayı kaldırdı: $people' : 'unassigned $people',
    'subtask.added' => tr ? 'alt görev ekledi: ${d['title']}' : 'added a subtask: ${d['title']}',
    'subtask.done' => tr ? 'alt görevi bitirdi: ${d['title']}' : 'finished a subtask: ${d['title']}',
    'subtask.undone' => tr ? 'alt görevi yeniden açtı: ${d['title']}' : 'reopened a subtask: ${d['title']}',
    'comment.added' => '${d['excerpt'] ?? ''}',
    'comment.removed' => tr ? 'yorumunu sildi' : 'deleted a comment',
    'file.added' => tr ? 'dosya ekledi: ${d['name']}' : 'attached ${d['name']}',
    'file.removed' => tr ? 'dosyayı kaldırdı: ${d['name']}' : 'removed ${d['name']}',
    _ => type,
  };
}

String describeNotice(String type, Json d) {
  final who = '${d['actor'] ?? 'Panok'}';
  final tr = turkish;
  return switch (type) {
    'assigned' => tr ? '$who size bir iş atadı' : '$who assigned you a job',
    'mentioned' => tr ? '$who sizden bahsetti' : '$who mentioned you',
    'commented' => tr ? '$who yorum yazdı' : '$who commented',
    'moved' => tr ? '$who kartı ${d['toName']} sütununa taşıdı' : '$who moved the card to ${d['toName']}',
    'completed' => tr ? '$who işi bitirdi' : '$who finished the job',
    'updated' => '$who ${describeActivity('${d['activity']}', d)}',
    'reminder' => '${tr ? 'Hatırlatma' : 'Reminder'}: ${_when(d['dueAt'], d['hasTime'])}',
    _ => who,
  };
}
