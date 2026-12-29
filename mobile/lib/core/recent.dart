import 'models.dart';

/// What someone searched for and opened from the search, newest first. Kept with their other preferences, so the phone and the browser know the same.
/// Mirrors web/src/ui/parts/recent.ts.
typedef Found = ({String kind, String id});

List<String> _list(Json prefs, String key) => prefs[key] is List ? (prefs[key] as List).cast<String>() : const [];

List<String> searchedWords(Json prefs, String workspace) => _list(prefs, 'searches:$workspace');
List<Found> foundBefore(Json prefs, String workspace) => [
  for (final entry in _list(prefs, 'found:$workspace'))
    if (entry.split(':') case [final kind, final id] when const {'card', 'board', 'org'}.contains(kind)) (kind: kind, id: id),
];

Json rememberSearch(Json prefs, String workspace, String text, Found opened) {
  final trimmed = text.trim(), word = trimmed.length > 80 ? trimmed.substring(0, 80) : trimmed, entry = '${opened.kind}:${opened.id}';
  return {
    if (word.length > 1) 'searches:$workspace': [word, ...searchedWords(prefs, workspace).where((old) => old.toLowerCase() != word.toLowerCase())].take(10).toList(),
    'found:$workspace': [entry, ..._list(prefs, 'found:$workspace').where((old) => old != entry)].take(15).toList(),
  };
}
Json forgetSearches(String workspace) => {'searches:$workspace': null, 'found:$workspace': null};
