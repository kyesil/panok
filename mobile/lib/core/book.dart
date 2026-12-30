import 'dart:convert';

import 'api.dart';
import 'dates.dart';
import 'i18n.dart';
import 'models.dart';

dynamic _copy(dynamic value) => jsonDecode(jsonEncode(value));
String _now() => DateTime.now().toUtc().toIso8601String();
const _apart = ['description', 'remindMinutes', 'subtasks', 'comments', 'files', 'activity', 'remindedFor'];

/// A workspace held on the phone, answering the same requests as the server, in the same shapes. Used in two ways:
/// for someone without an account it is where their work lives; for someone with one it carries on from the saved
/// copies while there is no connection ([partial]: it then knows only what this phone has seen).
class Book {
  Book({required this.me, required this.workspace, List<Json>? cards, List<Json>? recent, List<Json>? notices, List<Json>? files, this.partial = false, this.counter = 0, this.seq = 0})
      : cards = cards ?? [], recent = recent ?? [], notices = notices ?? [], files = files ?? [];
  Book.from(Json json) : this(
    me: json['me'], workspace: json['workspace'], cards: _list(json['cards']), recent: _list(json['recent']), notices: _list(json['notices']), files: _list(json['files']),
    partial: json['partial'] == true, counter: json['counter'], seq: json['seq']);
  /// The first workspace of someone who has not signed in: one board with the usual columns, as the server would make it.
  factory Book.fresh({required String userId, required String name}) {
    final book = Book(me: {'id': userId, 'name': name, 'email': '', 'prefs': <String, dynamic>{}}, workspace: {
      'id': newId(), 'name': t('phoneWorkspace'), 'role': 'owner', 'seq': 0, 'boards': <Json>[], 'archivedBoards': <Json>[], 'labels': <Json>[],
      'members': [{'id': userId, 'name': name, 'email': '', 'role': 'owner'}], 'organizations': <Json>[], 'contacts': <Json>[], 'ai': null,
    });
    book._addBoard({'name': t('phoneBoard'), 'color': 'sage'});
    return book;
  }

  final Json me, workspace;
  /// In board order: where a card stands in this list is where it stands in its column.
  final List<Json> cards;
  /// [files]: those that belong to no card.
  final List<Json> recent, notices, files;
  final bool partial;
  int counter, seq;
  /// Set when a reminder has come due, which is worth keeping although nothing was asked to change.
  bool reminded = false;
  /// Nothing has been written into it yet.
  bool get untouched => seq == 0;

  static List<Json> _list(Object? value) => (value as List? ?? const []).cast<Json>().toList();
  Json toJson() => {'me': me, 'workspace': workspace, 'cards': cards, 'recent': recent, 'notices': notices, 'files': files, 'partial': partial, 'counter': counter, 'seq': seq};

  String get id => workspace['id'];
  String get _me => me['id'];
  List<Json> _of(String key) => (workspace[key] as List).cast<Json>();
  Iterable<Json> get _allBoards => [..._of('boards'), ..._of('archivedBoards')];
  static Never _missing() => throw const ApiError('not_found', 404);
  static Json _find(Iterable<Json> list, Object? id) => list.where((item) => item['id'] == id).firstOrNull ?? _missing();
  Json _card(String id) => _find(cards, id);
  Json _board(String id) => _find(_allBoards, id);
  (Json board, Json column)? _place(Object? columnId) {
    for (final board in _allBoards) {
      for (final column in (board['columns'] as List).cast<Json>()) { if (column['id'] == columnId) return (board, column); }
    }
    return null;
  }
  String _kind(Json card) => _place(card['columnId'])?.$2['kind'] ?? 'normal';

  /// The answer is always a copy: what a screen does to it does not reach in here.
  dynamic call(String method, String path, [Object? body]) {
    final uri = Uri.parse(path), parts = uri.pathSegments, query = uri.queryParameters;
    final input = (_copy(body ?? const <String, dynamic>{}) as Map).cast<String, dynamic>();
    if (parts.first == 'me' && !partial) return _copy(_mine(method, parts.sublist(1), query, input));
    // What cannot be answered from here needs the connection.
    if (parts.length < 2 || parts.first != 'w' || parts[1] != id) throw const ApiError('offline', 0);
    final result = _copy(_answer(method, parts.sublist(2), query, input));
    if (method != 'GET') workspace['seq'] = ++seq;
    return result;
  }

  /* ---- the person ------------------------------------------------------------- */
  Object _mine(String method, List<String> rest, Map<String, String> query, Json input) {
    switch ((method, rest)) {
      case ('GET', []):
        return {
          'user': {...me, 'lastWorkspaceId': id}, 'workspaces': [{'id': id, 'name': workspace['name'], 'role': 'owner', 'memberCount': 1}],
          'server': {'maxUploadBytes': 50 << 20, 'mail': false, 'push': false},
        };
      case ('PATCH', []):
        if (input['name'] case final String name) {
          me['name'] = name;
          for (final member in _of('members')) { member['name'] = name; }
          for (final card in cards) {
            for (final entry in [..._list(card['activity']), ..._list(card['comments']), ?card['lastActivity'] as Json?]) { entry[entry.containsKey('author') ? 'author' : 'actor'] = name; }
          }
          for (final entry in recent) { entry['actor'] = name; }
          workspace['seq'] = ++seq;
        }
        final prefs = me['prefs'] as Map;
        (input['prefs'] as Map?)?.forEach((key, value) => value == null ? prefs.remove(key) : prefs[key] = value);
      case ('GET', ['notifications']):
        _remind();
        final shown = notices.where((note) => (query['unread'] != 'true' || note['readAt'] == null) && query['before'] == null).take(50);
        return {'items': shown.toList(), 'unread': notices.where((note) => note['readAt'] == null).length};
      case ('POST', ['notifications', 'read']):
        for (final note in notices.where((note) => note['readAt'] == null && (input['all'] == true || note['cardId'] == input['cardId'] || ((input['ids'] as List?)?.contains(note['id']) ?? false)))) { note['readAt'] = _now(); }
      default: _missing();
    }
    return const {'ok': true};
  }

  /// Nobody else can remind this person, so it happens here, whenever the app is open. A day later it would help nobody.
  void _remind() {
    final now = DateTime.now().toUtc();
    for (final card in cards) {
      final due = card['dueAt'], minutes = card['remindMinutes'];
      if (due == null || minutes == null || card['archivedAt'] != null || _kind(card) != 'normal') continue;
      final at = parseDate(due).toUtc().subtract(Duration(minutes: minutes)), key = at.toIso8601String();
      if (at.isAfter(now) || card['remindedFor'] == key) continue;
      card['remindedFor'] = key;
      reminded = true;
      if (now.difference(at).inHours >= 24) continue;
      notices.insert(0, {
        'id': newId(), 'type': 'reminder', 'data': {'dueAt': due, 'hasTime': card['dueHasTime']}, 'readAt': null, 'createdAt': _now(), 'workspaceId': id, 'workspaceName': workspace['name'],
        'boardId': card['boardId'], 'boardName': _board(card['boardId'])['name'], 'cardId': card['id'], 'cardTitle': card['title'], 'cardNumber': card['number'], 'actorId': null, 'actor': null,
      });
    }
    if (notices.length > 100) notices.length = 100;
  }

  /* ---- the workspace ------------------------------------------------------------ */
  Object _answer(String method, List<String> rest, Map<String, String> query, Json input) {
    switch ((method, rest)) {
      case ('GET', []): return workspace;
      case ('PATCH', []): workspace['name'] = input['name'];
      case ('GET', ['sync']):
        final since = int.tryParse(query['since'] ?? '') ?? 0;
        return {'seq': seq, 'resync': seq != since, 'workspace': false, 'boardIds': const [], 'cardIds': const []};
      case ('GET', ['home']): return _home();
      case ('GET', ['cards']): return _query(query);

      case ('POST', ['boards']): return {'id': _addBoard(input)};
      case ('PATCH', ['boards', final one]):
        final board = _board(one), from = _of('boards').contains(board) ? 'boards' : 'archivedBoards';
        for (final key in ['name', 'color']) { if (input[key] != null) board[key] = input[key]; }
        if (input['archived'] case final bool archived) {
          (workspace[from] as List).remove(board);
          board['archivedAt'] = archived ? _now() : null;
          (workspace[archived ? 'archivedBoards' : 'boards'] as List).add(board);
        }
      case ('POST', ['boards', final one, 'columns']):
        final column = {'id': input['id'] ?? newId(), 'name': input['name'], 'kind': input['kind'] ?? 'normal'};
        (_board(one)['columns'] as List).add(column);
        return {'id': column['id']};
      case ('PATCH', ['boards', final one, 'columns', final two]):
        final columns = _board(one)['columns'] as List, column = _find(columns.cast<Json>(), two);
        if (input['name'] != null) column['name'] = input['name'];
        if (input['kind'] case final String kind) {
          column['kind'] = kind;
          _settle(column);
        }
        if (input.containsKey('beforeId')) {
          columns.remove(column);
          final at = columns.indexWhere((other) => other['id'] == input['beforeId']);
          at < 0 ? columns.add(column) : columns.insert(at, column);
        }
      case ('DELETE', ['boards', final one, 'columns', final two]):
        final columns = _board(one)['columns'] as List, column = _find(columns.cast<Json>(), two);
        if (columns.length == 1) throw const ApiError('last_column', 409);
        final inside = cards.where((card) => card['columnId'] == two).toList();
        if (inside.isNotEmpty) {
          final target = columns.cast<Json>().where((other) => other['id'] == query['moveTo'] && other['id'] != two).firstOrNull;
          if (target == null) throw ApiError('column_not_empty', 409, {'count': inside.length});
          for (final card in inside) {
            cards..remove(card)..add(card);
            card..['columnId'] = target['id']..['lastMovedAt'] = _now();
            _happened(card, 'card.moved', {'from': two, 'to': target['id'], 'fromName': column['name'], 'toName': target['name'], 'toKind': target['kind']});
          }
          _settle(target);
        }
        columns.remove(column);

      case ('GET', ['events']) when !partial: return _events(query);

      case ('POST', ['cards']): return _addCard(input);
      case ('GET', ['cards', final one]):
        final card = _card(one);
        if (_of('archivedBoards').any((board) => board['id'] == card['boardId'])) _missing();
        if (card['comments'] is! List) throw const ApiError('offline', 0);
        return {...card, 'activity': _list(card['activity']).map(_told).toList()};
      case ('PATCH', ['cards', final one]): _change(_card(one), input);
      case ('DELETE', ['cards', final one]):
        final card = _card(one);
        if (card['archivedAt'] == null) throw const ApiError('conflict', 409);
        cards.remove(card);
        recent.removeWhere((entry) => entry['cardId'] == one);
        notices.removeWhere((entry) => entry['cardId'] == one);
      case ('POST', ['cards', final one, 'move']): return _move(_card(one), input);

      case ('POST', ['cards', final one, 'subtasks']):
        final card = _card(one), subtask = {'id': input['id'] ?? newId(), 'title': input['title'], 'doneAt': null, 'assigneeId': null, 'dueAt': null};
        _within(card, 'subtasks').add(subtask);
        _happened(card, 'subtask.added', {'title': input['title']});
        return {'id': subtask['id']};
      case ('PATCH', ['cards', final one, 'subtasks', final two]):
        final card = _card(one), list = _within(card, 'subtasks'), subtask = _find(list.cast<Json>(), two), was = subtask['doneAt'] != null;
        if (input['title'] != null) subtask['title'] = input['title'];
        if (input.containsKey('assigneeId')) subtask['assigneeId'] = input['assigneeId'];
        if (input.containsKey('beforeId')) {
          list.remove(subtask);
          final at = list.indexWhere((other) => other['id'] == input['beforeId']);
          at < 0 ? list.add(subtask) : list.insert(at, subtask);
        }
        if (input['done'] case final bool done when done != was) {
          subtask['doneAt'] = done ? _now() : null;
          _happened(card, done ? 'subtask.done' : 'subtask.undone', {'title': subtask['title']});
        }
      case ('DELETE', ['cards', final one, 'subtasks', final two]):
        final list = _within(_card(one), 'subtasks');
        list.remove(_find(list.cast<Json>(), two));

      case ('POST', ['cards', final one, 'comments']):
        final card = _card(one), comment = {'id': input['id'] ?? newId(), 'authorId': _me, 'author': me['name'], 'isAi': false, 'body': input['body'], 'editedAt': null, 'createdAt': _now()};
        _within(card, 'comments').insert(0, comment);
        _happened(card, 'comment.added', {'commentId': comment['id'], 'excerpt': _excerpt(input['body'])});
        return {'id': comment['id'], 'asksAssistant': false};
      case ('PATCH', ['cards', final one, 'comments', final two]):
        final card = _card(one), comment = _find(_within(card, 'comments').cast<Json>(), two);
        comment..['body'] = input['body']..['editedAt'] = _now();
        for (final entry in _about(card, two)) { entry['data'] = {'commentId': two, 'excerpt': _excerpt(input['body'])}; }
      case ('DELETE', ['cards', final one, 'comments', final two]):
        final card = _card(one), list = _within(card, 'comments');
        list.remove(_find(list.cast<Json>(), two));
        for (final entry in _about(card, two)) { entry..['type'] = 'comment.removed'..['data'] = <String, dynamic>{}; }

      case ('POST', ['cards', final one, 'files']):
        final card = _card(one);
        _within(card, 'files').insert(0, {'id': input['id'], 'name': input['name'], 'mime': input['mime'], 'size': input['size'], 'uploaderId': _me, 'createdAt': _now()});
        _happened(card, 'file.added', {'name': input['name']});
      case ('DELETE', ['cards', final one, 'files', final two]):
        final card = _card(one), list = _within(card, 'files'), file = _find(list.cast<Json>(), two);
        list.remove(file);
        _happened(card, 'file.removed', {'name': file['name']});

      // Of a workspace on the server this phone knows only some files, and must not call them all.
      case ('GET', ['files']) when !partial: return _files(query);
      case ('POST', ['files']) when !partial:
        files.insert(0, {'id': input['id'], 'name': input['name'], 'mime': input['mime'], 'size': input['size'], 'uploaderId': _me, 'createdAt': _now()});
      case ('DELETE', ['files', final one]) when !partial:
        final own = files.where((file) => file['id'] == one).firstOrNull;
        if (own != null) { files.remove(own); break; }
        final card = cards.where((card) => _list(card['files']).any((file) => file['id'] == one)).firstOrNull ?? _missing();
        return _answer('DELETE', ['cards', card['id'], 'files', one], query, input);

      case ('POST', ['labels' || 'organizations']):
        final item = {if (rest.first == 'organizations') ...{'kind': 'municipality', 'phone': null, 'email': null, 'address': null, 'notes': null, 'lat': null, 'lng': null}, ...input, 'id': input['id'] ?? newId()};
        (workspace[rest.first] as List).add(item);
        return {'id': item['id']};
      case ('POST', ['organizations', final one, 'contacts']):
        _find(_of('organizations'), one);
        final person = {'title': null, 'phone': null, 'email': null, ...input, 'id': input['id'] ?? newId(), 'organizationId': one};
        (workspace['contacts'] as List).add(person);
        return {'id': person['id']};
      case ('POST', ['contacts']):
        if (input['organizationId'] != null) _find(_of('organizations'), input['organizationId']);
        final person = {'title': null, 'phone': null, 'email': null, 'organizationId': null, ...input, 'id': input['id'] ?? newId()};
        (workspace['contacts'] as List).add(person);
        return {'id': person['id']};
      case ('PATCH', [('organizations' || 'contacts') && final which, final one]):
        _find(_of(which), one).addAll(input);
        // Cards that named only the person now name the institution too.
        if (which == 'contacts' && input['organizationId'] != null) { for (final card in cards.where((card) => card['contactId'] == one && card['organizationId'] == null)) { card['organizationId'] = input['organizationId']; } }
      case ('DELETE', ['organizations', final one]):
        (workspace['organizations'] as List).remove(_find(_of('organizations'), one));
        (workspace['contacts'] as List).removeWhere((person) => person['organizationId'] == one);
        for (final card in cards.where((card) => card['organizationId'] == one)) { card..['organizationId'] = null..['contactId'] = null; }
      case ('DELETE', ['contacts', final one]):
        (workspace['contacts'] as List).remove(_find(_of('contacts'), one));
        for (final card in cards.where((card) => card['contactId'] == one)) { card['contactId'] = null; }
      default: throw const ApiError('offline', 0);
    }
    return const {'ok': true};
  }

  String _addBoard(Json input) {
    final names = turkish ? ['Plan', 'Bekliyor', 'Yapılıyor', 'Bitti', 'İptal'] : ['Plan', 'Waiting', 'In progress', 'Done', 'Cancelled'];
    final ids = (input['columnIds'] as List?) ?? [for (final _ in names) newId()], board = <String, dynamic>{
      'id': input['id'] ?? newId(), 'name': input['name'], 'color': input['color'] ?? 'sage', 'archivedAt': null,
      'columns': [for (final (i, name) in names.indexed) <String, dynamic>{'id': ids[i], 'name': name, 'kind': i == 3 ? 'done' : i == 4 ? 'cancelled' : 'normal'}],
    };
    (workspace['boards'] as List).add(board);
    return board['id'];
  }

  /// A card's own list. Only a card that has been opened on this phone has one.
  List<dynamic> _within(Json card, String key) => card[key] is List ? card[key] as List : throw const ApiError('offline', 0);
  Iterable<Json> _about(Json card, String commentId) => [..._list(card['activity']), ...recent, ?card['lastActivity'] as Json?].where((entry) => (entry['data'] as Map)['commentId'] == commentId);
  static String _excerpt(String body) {
    final text = body.replaceAllMapped(RegExp(r'@\[([^\]]+)\]\(([0-9a-f-]{36}|panok)\)'), (match) => '@${match[1]}').replaceAll(RegExp(r'\s+'), ' ').trim();
    return text.length > 140 ? '${text.substring(0, 139)}…' : text;
  }

  int _last = 0;
  /// Written into the card's history and made its latest state.
  void _happened(Json card, String type, Json data) {
    final clock = DateTime.now().microsecondsSinceEpoch, now = _now();
    _last = clock > _last ? clock : _last + 1;
    Json entry() => {'id': _last, 'type': type, 'data': {...data}, 'via': 'mobile', 'createdAt': now, 'actorId': _me, 'actor': me['name'], 'cardId': card['id'], 'boardId': card['boardId'], 'cardTitle': card['title'], 'cardNumber': card['number']};
    if (card['activity'] is List) {
      final history = card['activity'] as List..insert(0, entry());
      if (history.length > 200) history.length = 200;
    }
    recent.insert(0, entry());
    if (recent.length > 60) recent.length = 60;
    card..['lastActivity'] = {'type': type, 'data': {...data}, 'actorId': _me, 'actor': me['name']}..['lastActivityAt'] = now..['version'] = (card['version'] as int) + 1;
  }

  /// History names a card as it is called now.
  Json _told(Json entry) {
    final card = cards.where((card) => card['id'] == entry['cardId']).firstOrNull;
    return card == null ? entry : {...entry, 'cardTitle': card['title'], 'cardNumber': card['number']};
  }

  /// Everything that happened on the cards of this phone, sifted as the server does it.
  Json _events(Map<String, String> query) {
    List<String> list(String key) => (query[key] ?? '').split(',').where((item) => item.isNotEmpty).toList();
    final boards = list('boardIds'), people = list('actorIds'), kinds = [for (final kind in list('kinds')) ...?eventKinds[kind]], words = fold((query['q'] ?? '').trim()).split(RegExp(r'\s+')).where((word) => word.isNotEmpty).toList();
    final from = query['from'] == null ? null : parseDate(query['from']!), to = query['to'] == null ? null : parseDate(query['to']!), before = int.tryParse(query['before'] ?? ''), limit = int.tryParse(query['limit'] ?? '') ?? 50;
    final found = <Json>[];
    for (final card in cards) {
      if (boards.isNotEmpty && !boards.contains(card['boardId'])) continue;
      final comments = {for (final comment in _list(card['comments'])) comment['id']: comment['body']};
      for (final entry in _list(card['activity'])) {
        final when = parseDate(entry['createdAt']), data = entry['data'] as Map;
        if (people.isNotEmpty && !people.contains(entry['actorId']) || kinds.isNotEmpty && !kinds.contains(entry['type']) || before != null && (entry['id'] as int) >= before) continue;
        if (from != null && when.isBefore(from) || to != null && !when.isBefore(to)) continue;
        final text = fold([card['title'], comments[data['commentId']], for (final key in const ['excerpt', 'title', 'name', 'names', 'fromName', 'toName', 'to']) if (key != 'to' || entry['type'] == 'card.renamed') data[key]].nonNulls.join('\n'));
        if (words.every(text.contains)) found.add(entry);
      }
    }
    found.sort((a, b) => (b['id'] as int) - (a['id'] as int));
    return {'items': found.take(limit).map(_told).toList(), 'more': found.length > limit};
  }

  /// "Is this job finished" follows the kind of the column.
  void _settle(Json column) {
    for (final card in cards.where((card) => card['columnId'] == column['id'])) { card['completedAt'] = column['kind'] == 'done' ? card['completedAt'] ?? _now() : null; }
  }

  Json _addCard(Json input) {
    final same = cards.where((card) => card['id'] == input['id'] && input['id'] != null).firstOrNull;
    if (same != null) return {'id': same['id'], 'number': same['number']};
    final (board, column) = input['columnId'] != null ? _place(input['columnId']) ?? _missing() : () {
      final board = _board(input['boardId']), columns = (board['columns'] as List).cast<Json>();
      return (board, columns.where((column) => column['kind'] == 'normal').firstOrNull ?? columns.first);
    }();
    final now = _now(), contact = input['contactId'];
    // The server gives the number; until then the card has none.
    final card = <String, dynamic>{
      'id': input['id'] ?? newId(), 'number': partial ? 0 : ++counter, 'title': input['title'], 'boardId': board['id'], 'columnId': column['id'], 'version': 1, 'description': input['description'] ?? '',
      'startAt': null, 'dueAt': input['dueAt'], 'dueHasTime': input['dueHasTime'] ?? false, 'remindMinutes': input['dueAt'] == null ? null : input['remindMinutes'],
      'completedAt': column['kind'] == 'done' ? now : null, 'archivedAt': null, 'lastActivityAt': now, 'lastMovedAt': now, 'createdAt': now, 'createdBy': _me,
      'organizationId': (contact == null ? null : _employer(contact)) ?? input['organizationId'], 'contactId': contact, 'labelIds': input['labelIds'] ?? <String>[], 'assigneeIds': <String>[], 'watcherIds': [_me],
      'subtasks': <Json>[], 'comments': <Json>[], 'files': <Json>[], 'activity': <Json>[], 'lastActivity': null,
    };
    cards.add(card);
    _happened(card, 'card.created', {'title': card['title']});
    if (input['assigneeIds'] case final List people when people.isNotEmpty) _assign(card, people.cast());
    return {'id': card['id'], 'number': card['number']};
  }

  /// Where someone works, or null for someone without an institution.
  String? _employer(Object? contact) => ContactData(_find(_of('contacts'), contact)).organizationId;

  Iterable<Json> get _everyFile => [
    for (final file in files) {...file, 'cardId': null, 'cardTitle': null, 'cardNumber': null, 'boardId': null},
    for (final card in cards) for (final file in _list(card['files'])) {...file, 'cardId': card['id'], 'cardTitle': card['title'], 'cardNumber': card['number'], 'boardId': card['boardId']},
  ];
  static final _document = RegExp(r'\.(pdf|docx?|xls[xm]?|pptx?|od[tsp]|txt|md|csv|rtf)$', caseSensitive: false);
  Json _files(Map<String, String> query) {
    final words = fold((query['q'] ?? '').trim()).split(RegExp(r'\s+')).where((word) => word.isNotEmpty);
    String kind(Json file) => (file['mime'] as String).startsWith('image/') ? 'image' : _document.hasMatch(file['name']) ? 'document' : 'other';
    final found = _everyFile.where((file) => (query['kind'] == null || query['kind'] == kind(file)) && words.every('${fold(file['name'])}\n${fold(file['cardTitle'] ?? '')}'.contains)).toList()
      ..sort((a, b) => _date(b, 'createdAt')!.compareTo(_date(a, 'createdAt')!));
    return {'total': found.length, 'files': [for (final file in found.take(int.tryParse(query['limit'] ?? '') ?? 60)) {...file, 'readable': null, 'glimpse': null}]};
  }

  void _assign(Json card, List<String> next) {
    final now = (card['assigneeIds'] as List).cast<String>();
    List<String> names(Iterable<String> ids) => [for (final id in ids) ?_of('members').where((member) => member['id'] == id).firstOrNull?['name'] as String?];
    final added = names(next.where((id) => !now.contains(id))), removed = names(now.where((id) => !next.contains(id)));
    card['assigneeIds'] = next;
    if (removed.isNotEmpty) _happened(card, 'card.unassigned', {'names': removed});
    if (added.isNotEmpty) _happened(card, 'card.assigned', {'names': added});
  }

  void _change(Json card, Json input) {
    List<String> merged(String key, String add, String remove) => {...(card[key] as List).cast<String>(), ...?(input[add] as List?)?.cast<String>()}.where((id) => !((input[remove] as List?)?.contains(id) ?? false)).toList();
    if (input['title'] case final String title when title != card['title']) {
      final from = card['title'];
      card['title'] = title;
      _happened(card, 'card.renamed', {'from': from, 'to': title});
    }
    if (input['description'] case final String text when text != card['description']) {
      card..['description'] = text..['hasDescription'] = text.isNotEmpty;
      _happened(card, 'card.described', {});
    }
    if (['dueAt', 'dueHasTime', 'startAt'].any(input.containsKey)) {
      final before = (card['dueAt'], card['dueHasTime']);
      for (final key in ['dueAt', 'dueHasTime', 'startAt']) { if (input.containsKey(key)) card[key] = input[key]; }
      if (before != (card['dueAt'], card['dueHasTime'])) _happened(card, 'card.due', {'dueAt': card['dueAt'], 'hasTime': card['dueHasTime']});
    }
    if (input.containsKey('remindMinutes')) card['remindMinutes'] = input['remindMinutes'];
    if (input.containsKey('organizationId') || input.containsKey('contactId')) {
      final before = card['organizationId'], chosen = input.containsKey('contactId'), contact = chosen ? input['contactId'] : card['contactId'];
      var place = input.containsKey('organizationId') ? input['organizationId'] : before;
      final employer = contact == null ? null : _employer(contact);
      if (chosen) place = employer ?? place;
      // Only the institution changes: its own people stay behind with it, someone without an institution stays on the card.
      card..['organizationId'] = place..['contactId'] = chosen || employer == null || employer == place ? contact : null;
      if (place != before) _happened(card, 'card.organization', {'name': _of('organizations').where((item) => item['id'] == place).firstOrNull?['name']});
    }
    if (input['addLabels'] != null || input['removeLabels'] != null) card['labelIds'] = merged('labelIds', 'addLabels', 'removeLabels');
    if (input['assign'] != null || input['unassign'] != null) _assign(card, merged('assigneeIds', 'assign', 'unassign'));
    if (input['watching'] case final bool on) card['watcherIds'] = {...(card['watcherIds'] as List).cast<String>(), _me}.where((id) => on || id != _me).toList();
    if (input['archived'] case final bool archived when archived != (card['archivedAt'] != null)) {
      card['archivedAt'] = archived ? _now() : null;
      _happened(card, archived ? 'card.archived' : 'card.restored', {});
    }
  }

  Json _move(Json card, Json input) {
    final (board, to) = _place(input['columnId']) ?? _missing();
    final from = _place(card['columnId'])?.$2 ?? to, before = input['beforeId'];
    final line = cards.where((other) => other['columnId'] == from['id']).toList(), at = line.indexOf(card);
    final was = {'columnId': from['id'], 'beforeId': at + 1 < line.length ? line[at + 1]['id'] : null};
    if (before != card['id']) {
      cards.remove(card);
      final place = cards.indexWhere((other) => other['id'] == before && other['columnId'] == to['id']);
      place < 0 ? cards.add(card) : cards.insert(place, card);
      if (identical(from, to)) {
        card['version'] = (card['version'] as int) + 1;
      } else {
        card..['columnId'] = to['id']..['lastMovedAt'] = _now()..['completedAt'] = to['kind'] == 'done' ? card['completedAt'] ?? _now() : null;
        final type = to['kind'] == 'done' && from['kind'] != 'done' ? 'card.completed' : from['kind'] != 'normal' && to['kind'] == 'normal' ? 'card.reopened' : 'card.moved';
        _happened(card, type, {'from': from['id'], 'to': to['id'], 'fromName': from['name'], 'toName': to['name'], 'toKind': to['kind']});
        card['boardId'] = board['id'];
      }
    }
    return {'version': card['version'], 'was': was};
  }

  /* ---- lists --------------------------------------------------------------------- */
  /// What lists show of a card: everything but its contents, which are counted.
  Json _summary(Json card) {
    int count(String list, String known, [bool Function(dynamic item)? which]) => card[list] is List ? (which == null ? (card[list] as List).length : (card[list] as List).where(which).length) : card[known] ?? 0;
    return {
      for (final MapEntry(:key, :value) in card.entries) if (!_apart.contains(key)) key: value,
      'excerpt': card['description'] is String ? brief(card['description']) : card['excerpt'] ?? '',
      'hasDescription': card['description'] is String ? (card['description'] as String).isNotEmpty : card['hasDescription'] == true,
      'subtasksDone': count('subtasks', 'subtasksDone', (item) => item['doneAt'] != null), 'subtasksTotal': count('subtasks', 'subtasksTotal'),
      'commentCount': count('comments', 'commentCount'), 'fileCount': count('files', 'fileCount'),
    };
  }

  static DateTime? _date(Json card, String key) => card[key] == null ? null : parseDate(card[key]);

  Json _query(Map<String, String> query, {bool Function(Json card)? also}) {
    final now = DateTime.now(), today = DateTime(now.year, now.month, now.day);
    List<String> ids(String key) => (query[key] ?? '').split(',').where((id) => id.isNotEmpty).toList();
    final only = query.containsKey('ids') ? ids('ids') : null, boards = ids('boardIds'), people = ids('assigneeIds'), labels = ids('labelIds'), places = ids('organizationIds'), words = fold((query['q'] ?? '').trim()).split(RegExp(r'\s+')).where((word) => word.isNotEmpty).toList();
    final closed = {for (final board in _of('archivedBoards')) board['id']}, archived = query['archived'] == 'true', status = query['status'], from = query['dueFrom'], to = query['dueTo'];
    final number = RegExp(r'^#?(\d+)$').firstMatch((query['q'] ?? '').trim())?[1];
    final names = {for (final item in [..._of('labels'), ..._of('organizations')]) item['id']: fold(item['name'])};
    final found = cards.where((card) {
      if (closed.contains(card['boardId']) || (card['archivedAt'] != null) != archived) return false;
      if (only != null && !only.contains(card['id'])) return false;
      if (boards.isNotEmpty && !boards.contains(card['boardId'])) return false;
      if (places.isNotEmpty && !places.contains(card['organizationId'])) return false;
      if (labels.isNotEmpty && !(card['labelIds'] as List).any(labels.contains)) return false;
      if (people.isNotEmpty && !(card['assigneeIds'] as List).any(people.contains) && !(people.contains('none') && (card['assigneeIds'] as List).isEmpty)) return false;
      final kind = _kind(card), due = _date(card, 'dueAt');
      if (status == 'open' && kind != 'normal' || status == 'done' && kind != 'done' || status == 'cancelled' && kind != 'cancelled') return false;
      final inTime = switch (query['due']) {
        'overdue' => kind == 'normal' && due != null && due.isBefore(card['dueHasTime'] == true ? now : today),
        'today' => due != null && !due.isBefore(today) && due.isBefore(DateTime(today.year, today.month, today.day + 1)),
        'week' => due != null && !due.isBefore(today) && due.isBefore(DateTime(today.year, today.month, today.day + 7)),
        'none' => due == null, 'any' => due != null, _ => true,
      };
      if (!inTime) return false;
      if (from != null && (due == null || due.isBefore(parseDate(from)))) return false;
      if (to != null && !((_date(card, 'startAt') ?? due)?.isBefore(parseDate(to)) ?? false)) return false;
      if (words.isNotEmpty) {
        final text = [fold(card['title']), fold(card['description'] ?? ''), names[card['organizationId']] ?? '', for (final id in card['labelIds'] as List) names[id] ?? ''].join('\n');
        if (!words.every(text.contains) && '${card['number']}' != number) return false;
      }
      return also == null || also(card);
    }).toList();
    int late(DateTime? a, DateTime? b) => a == null ? (b == null ? 0 : 1) : b == null ? -1 : a.compareTo(b);
    int newest(String key, Json a, Json b) => _date(b, key)!.compareTo(_date(a, key)!);
    switch (query['sort'] ?? 'activity') {
      case 'activity': found.sort((a, b) => newest('lastActivityAt', a, b));
      case 'completed': found.sort((a, b) => late(_date(b, 'completedAt'), _date(a, 'completedAt')));
      case 'moved': found.sort((a, b) => newest('lastMovedAt', a, b));
      case 'created': found.sort((a, b) => newest('createdAt', a, b));
      case 'title': found.sort((a, b) => fold(a['title']).compareTo(fold(b['title'])));
      case 'due': found.sort((a, b) { final by = late(_date(a, 'dueAt'), _date(b, 'dueAt')); return by != 0 ? by : newest('lastActivityAt', a, b); });
    }
    return {'total': found.length, 'cards': [for (final card in found.take(int.tryParse(query['limit'] ?? '') ?? 100)) _summary(card)]};
  }

  Json _home() {
    bool followed(Json card) => (card['watcherIds'] as List).contains(_me);
    final quiet = DateTime.now().subtract(const Duration(days: 3));
    List<dynamic> list(Map<String, String> query, [bool Function(Json card)? also]) => _query({'status': 'open', ...query}, also: also)['cards'];
    final open = _query({'status': 'open', 'sort': 'due', 'limit': '200'}), done = _query({'status': 'done', 'sort': 'completed', 'limit': '60'});
    return {
      'open': open['cards'], 'openTotal': open['total'], 'done': done['cards'], 'doneTotal': done['total'],
      'assigned': list({'assigneeIds': _me, 'sort': 'due', 'limit': '200'}), 'overdue': list({'due': 'overdue', 'sort': 'due', 'limit': '20'}, followed),
      'unassigned': list({'assigneeIds': 'none', 'sort': 'created', 'limit': '20'}, followed), 'stale': list({'sort': 'activity', 'limit': '20'}, (card) => followed(card) && _date(card, 'lastActivityAt')!.isBefore(quiet)),
      'following': list({'sort': 'activity', 'limit': '60'}, followed), 'recent': recent.take(30).map(_told).toList(),
    };
  }

  /* ---- where it comes from and goes to ------------------------------------------- */
  /// Adds a copy the server gave earlier. Copies of one card meet here in any order: the newer says how it is, the older fills in what the newer left out.
  void learn(Json card) {
    final known = cards.where((other) => other['id'] == card['id']).firstOrNull;
    if (known == null) { cards.add(_copy(card)); return; }
    if ((card['version'] as int) > (known['version'] as int)) { known.addAll(_copy(card)); } else { (_copy(card) as Json).forEach((key, value) => known.putIfAbsent(key, () => value)); }
  }

  /// Everything, in the shape POST /me/import takes. Files follow on their own.
  Json export() => {
    'id': id, 'name': workspace['name'],
    'boards': [for (final board in _allBoards) {'id': board['id'], 'name': board['name'], 'color': board['color'], 'archived': board['archivedAt'] != null, 'columns': board['columns']}],
    'labels': workspace['labels'], 'organizations': workspace['organizations'], 'contacts': workspace['contacts'],
    'cards': [for (final card in cards) {
      for (final key in ['id', 'number', 'columnId', 'title', 'description', 'startAt', 'dueAt', 'dueHasTime', 'remindMinutes', 'completedAt', 'archivedAt', 'createdAt', 'lastMovedAt', 'organizationId', 'contactId', 'labelIds']) key: card[key],
      'mine': (card['assigneeIds'] as List).isNotEmpty, 'watching': (card['watcherIds'] as List).isNotEmpty,
      'subtasks': [for (final item in _list(card['subtasks'])) {'id': item['id'], 'title': item['title'], 'doneAt': item['doneAt'], 'mine': item['assigneeId'] != null}],
      'comments': [for (final item in _list(card['comments'])) {'id': item['id'], 'body': item['body'], 'createdAt': item['createdAt'], 'editedAt': item['editedAt']}],
      // Sending a file writes its own line into the history.
      'activity': [for (final entry in _list(card['activity']).reversed) if (entry['type'] != 'file.added') {'type': entry['type'], 'data': entry['data'], 'createdAt': entry['createdAt']}],
    }],
  };
}
