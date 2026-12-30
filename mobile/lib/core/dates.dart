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
    'card.assigned' when d['subtaskId'] != null => tr ? 'alt görevi atadı: ${d['title']} ($people)' : 'assigned a subtask: ${d['title']} ($people)',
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

/// What someone looks for in the history, and which steps answer to it. Mirrors web/src/lib/steps.ts.
const eventKinds = {
  'created': ['card.created'], 'moved': ['card.moved', 'card.completed', 'card.reopened'], 'comment': ['comment.added', 'comment.removed'], 'people': ['card.assigned', 'card.unassigned'],
  'subtask': ['subtask.added', 'subtask.done', 'subtask.undone'], 'file': ['file.added', 'file.removed'],
  'card': ['card.renamed', 'card.described', 'card.due', 'card.organization', 'card.archived', 'card.restored'],
};

/// What one line of history holds: what it is called, and what the same person did along with it. Mirrors web/src/lib/steps.ts.
typedef Step = ({String type, Json data});
List<Step> stepsOf(String type, Json data) => [
  (type: type, data: data),
  for (final step in (data['also'] as List?) ?? const []) (type: '${step['type']}', data: (step['data'] as Map).cast<String, dynamic>()),
];
List<String> _few(Iterable<String> phrases) { final all = {...phrases}.toList(); return all.length > 5 ? [...all.take(4), turkish ? '${all.length - 4} değişiklik daha' : '${all.length - 4} more changes'] : all; }
String _spoken(Step step) => step.type == 'comment.added' ? '“${describeActivity(step.type, step.data)}”' : describeActivity(step.type, step.data);

/// A whole line of history, without the actor. What was written stands in quotes.
String describeLine(String type, Json d) => _few(stepsOf(type, d).map(_spoken)).join(', ');

/// The same with the card named in the sentence: what stands before and after its name, so the name can be set apart. Mirrors describeOnCard in web/src/lib/describe.ts.
(String, String) describeOnCard(String type, Json d) {
  final [first, ...rest] = stepsOf(type, d);
  final (before, after) = _onCard(first.type, first.data);
  if (rest.isEmpty) return (before, after);
  final more = _few(rest.map(_spoken)).join(', ');
  return (before, after.isEmpty ? 'and $more' : '$after, $more');
}
(String, String) _onCard(String type, Json d) {
  final people = (d['names'] as List?)?.join(', ') ?? '', tr = turkish, when = d['dueAt'] == null ? '' : _when(d['dueAt'], d['hasTime']), move = '${d['fromName']} → ${d['toName']}';
  return switch (type) {
    'card.created' => tr ? ('', 'kartını oluşturdu') : ('created', ''),
    'card.moved' => tr ? ('', 'kartını taşıdı: $move') : ('moved', move),
    'card.completed' => tr ? ('', 'işini bitirdi (${d['toName']})') : ('finished', '(${d['toName']})'),
    'card.reopened' => tr ? ('', 'işini yeniden açtı (${d['toName']})') : ('reopened', '(${d['toName']})'),
    'card.renamed' => tr ? ('', 'kartının adını değiştirdi') : ('renamed', ''),
    'card.described' => tr ? ('', 'kartının açıklamasını güncelledi') : ('updated the description of', ''),
    'card.due' => when.isEmpty ? (tr ? ('', 'kartının tarihini kaldırdı') : ('removed the date of', '')) : (tr ? ('', 'kartının tarihini $when yaptı') : ('set the date of', 'to $when')),
    'card.organization' => d['name'] == null ? (tr ? ('', 'kartının kurumunu kaldırdı') : ('removed the institution of', '')) : (tr ? ('', 'kartının kurumunu ${d['name']} yaptı') : ('set the institution of', 'to ${d['name']}')),
    'card.archived' => tr ? ('', 'kartını arşivledi') : ('archived', ''),
    'card.restored' => tr ? ('', 'kartını arşivden çıkardı') : ('restored', ''),
    'card.assigned' when d['subtaskId'] != null => tr ? ('', 'kartında alt görevi atadı: ${d['title']} ($people)') : ('assigned a subtask of', '– ${d['title']} ($people)'),
    'card.assigned' => tr ? ('', 'kartına atadı: $people') : ('assigned $people to', ''),
    'card.unassigned' => tr ? ('', 'kartından atamayı kaldırdı: $people') : ('unassigned $people from', ''),
    'subtask.added' => tr ? ('', 'kartına alt görev ekledi: ${d['title']}') : ('added a subtask to', '– ${d['title']}'),
    'subtask.done' => tr ? ('', 'kartında alt görevi bitirdi: ${d['title']}') : ('finished a subtask of', '– ${d['title']}'),
    'subtask.undone' => tr ? ('', 'kartında alt görevi yeniden açtı: ${d['title']}') : ('reopened a subtask of', '– ${d['title']}'),
    'comment.added' => tr ? ('', 'kartına yazdı: “${d['excerpt'] ?? ''}”') : ('commented on', '– “${d['excerpt'] ?? ''}”'),
    'comment.removed' => tr ? ('', 'kartındaki yorumunu sildi') : ('deleted a comment on', ''),
    'file.added' => tr ? ('', 'kartına dosya ekledi: ${d['name']}') : ('attached ${d['name']} to', ''),
    'file.removed' => tr ? ('', 'kartından dosyayı kaldırdı: ${d['name']}') : ('removed ${d['name']} from', ''),
    _ => (describeActivity(type, d), ''),
  };
}

/// The first words of a description as they read, without the marks that shape them. Mirrors web/src/lib/brief.ts.
String brief(String markdown, [int max = 240]) {
  String drop(String text, String marks, String Function(Match) with_) => text.replaceAllMapped(RegExp(marks, multiLine: true), with_);
  var text = drop(markdown, r'@\[([^\]]+)\]\(([0-9a-f-]{36}|panok)\)', (m) => '@${m[1]}');
  text = drop(text, r'!?\[([^\]]*)\]\([^)\s]*\)', (m) => m[1]!);
  text = drop(text, r'^\s*(`{3,}|~{3,}).*$', (_) => '');
  text = drop(text, r'^\s{0,3}(?:#{1,6}|>)\s+', (_) => '');
  text = drop(text, r'^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?', (_) => '');
  text = drop(text, r'^\s*(?:[-*_]\s*){3,}$', (_) => '');
  text = drop(text, r'(\*\*|__|~~|`)(?=\S)(.*?\S)\1', (m) => m[2]!);
  text = drop(text, r'(^|[\s(])[*_](?=\S)([^*_\n]*\S)[*_](?=$|[\s).,;:!?])', (m) => '${m[1]}${m[2]}');
  text = text.replaceAll(RegExp(r'\s+'), ' ').trim();
  return text.length > max ? '${text.substring(0, max - 1).trimRight()}…' : text;
}

/// A notification, actor included. What was written is not in it; it comes along as `excerpt`.
String describeNotice(String type, Json d) {
  final said = turkish ? 'yorum yazdı' : 'commented', told = type == 'commented' || type == 'mentioned';
  final rest = stepsOf(type, d).skip(1).map((step) => step.type == 'comment.added' ? said : describeActivity(step.type, step.data));
  return [_news(type, d), ..._few(rest.where((text) => !told || text != said))].join(', ');
}
String _news(String type, Json d) {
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
    'summary' => tr ? '${d['title']} hazır' : '${d['title']} is ready',
    _ => who,
  };
}
