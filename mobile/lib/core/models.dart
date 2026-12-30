/// Thin typed views over the JSON the server sends. They copy nothing, so cached and fresh data look the same.
typedef Json = Map<String, dynamic>;
List<Json> _list(Object? value) => (value as List? ?? const []).cast<Json>();
List<String> _ids(Object? value) => (value as List? ?? const []).cast<String>();
DateTime? _date(Object? value) => value == null ? null : parseDate(value as String);

/// Lists come straight from PostgreSQL ("2026-12-29 06:00:00+00"); everything else is ISO 8601.
DateTime parseDate(String value) => DateTime.parse(RegExp(r'[+-]\d\d$').hasMatch(value) && value.contains(':') ? '$value:00' : value).toLocal();

extension type CardData(Json json) implements Object {
  String get id => json['id'];
  int get number => json['number'];
  String get title => json['title'];
  String get boardId => json['boardId'];
  String get columnId => json['columnId'];
  int get version => json['version'];
  bool get hasDescription => json['hasDescription'] == true;
  /// The first words of the description, for the card's face. Servers before 1.1 do not send it.
  String get excerpt => json['excerpt'] ?? '';
  DateTime? get dueAt => _date(json['dueAt']);
  DateTime? get startAt => _date(json['startAt']);
  bool get dueHasTime => json['dueHasTime'] == true;
  bool get archived => json['archivedAt'] != null;
  DateTime? get completedAt => _date(json['completedAt']);
  DateTime get lastActivityAt => parseDate(json['lastActivityAt']);
  DateTime get createdAt => parseDate(json['createdAt']);
  String? get createdBy => json['createdBy'];
  String? get organizationId => json['organizationId'];
  String? get contactId => json['contactId'];
  List<String> get labelIds => _ids(json['labelIds']);
  List<String> get assigneeIds => _ids(json['assigneeIds']);
  List<String> get watcherIds => _ids(json['watcherIds']);
  int get subtasksDone => json['subtasksDone'];
  int get subtasksTotal => json['subtasksTotal'];
  int get commentCount => json['commentCount'];
  int get fileCount => json['fileCount'];
  Json? get lastActivity => json['lastActivity'];
  // Only on an opened card.
  String get description => json['description'] ?? '';
  int? get remindMinutes => json['remindMinutes'];
  List<Json> get subtasks => _list(json['subtasks']);
  List<Json> get comments => _list(json['comments']);
  List<Json> get files => _list(json['files']);
  List<ActivityData> get activity => _list(json['activity']) as List<ActivityData>;
}

/// A file of the workspace, on a card or on its own.
extension type FileData(Json json) implements Object {
  String get id => json['id'];
  String get name => json['name'];
  String get mime => json['mime'];
  int get size => (json['size'] as num).toInt();
  DateTime get createdAt => parseDate(json['createdAt']);
  String? get uploaderId => json['uploaderId'];
  String? get cardId => json['cardId'];
  String? get cardTitle => json['cardTitle'];
  String? get boardId => json['boardId'];
  /// Where the searched word stands in what the file says.
  String? get glimpse => json['glimpse'];
}

extension type ActivityData(Json json) implements Object {
  int get id => json['id'];
  String get type => json['type'];
  Json get data => (json['data'] as Map).cast<String, dynamic>();
  String? get actorId => json['actorId'];
  String? get actor => json['actor'];
  String get cardId => json['cardId'];
  String? get boardId => json['boardId'];
  String get cardTitle => json['cardTitle'];
  DateTime get createdAt => parseDate(json['createdAt']);
}

extension type NoticeData(Json json) implements Object {
  String get id => json['id'];
  String get type => json['type'];
  Json get data => {...(json['data'] as Map).cast<String, dynamic>(), 'actor': json['actor']};
  bool get unread => json['readAt'] == null;
  DateTime get createdAt => parseDate(json['createdAt']);
  String get workspaceId => json['workspaceId'];
  String get workspaceName => json['workspaceName'];
  /// Null, with its name and its board, for a summary.
  String? get cardId => json['cardId'];
  String? get cardTitle => json['cardTitle'];
  String? get boardName => json['boardName'];
  Map<String, String>? get summary => type != 'summary' ? null : {for (final key in ['about', 'period', 'from', 'to']) key: '${data[key]}'};
  String? get actorId => json['actorId'];
  String? get actor => json['actor'];
}

extension type ColumnData(Json json) implements Object {
  String get id => json['id'];
  String get name => json['name'];
  String get kind => json['kind'];
}

extension type BoardData(Json json) implements Object {
  String get id => json['id'];
  String get name => json['name'];
  String get color => json['color'];
  List<ColumnData> get columns => _list(json['columns']) as List<ColumnData>;
}

extension type MemberData(Json json) implements Object {
  String get id => json['id'];
  String get name => json['name'];
  String get email => json['email'];
  String get role => json['role'];
}

extension type LabelData(Json json) implements Object {
  String get id => json['id'];
  String get name => json['name'];
  String get color => json['color'];
}

extension type OrgData(Json json) implements Object {
  String get id => json['id'];
  String get name => json['name'];
  String get kind => json['kind'];
  String? get phone => json['phone'];
  String? get email => json['email'];
  String? get address => json['address'];
  String? get notes => json['notes'];
  num? get lat => json['lat'];
  num? get lng => json['lng'];
  bool get hasPlace => address != null || lat != null;
}

extension type ContactData(Json json) implements Object {
  String get id => json['id'];
  /// Someone can stand without an institution; the server says so to phones with "", which 1.0 can read.
  String? get organizationId => json['organizationId'] == '' ? null : json['organizationId'];
  String get name => json['name'];
  String? get title => json['title'];
  String? get phone => json['phone'];
  String? get email => json['email'];
}

/// One workspace: everything a screen needs to name what a card points at.
class Workspace {
  Workspace(this.json)
      : boards = _list(json['boards']) as List<BoardData>,
        archivedBoards = _list(json['archivedBoards']) as List<BoardData>,
        labels = _list(json['labels']) as List<LabelData>,
        members = _list(json['members']) as List<MemberData>,
        organizations = _list(json['organizations']) as List<OrgData>,
        contacts = _list(json['contacts']) as List<ContactData> {
    for (final board in [...boards, ...archivedBoards]) {
      _boards[board.id] = board;
      for (final column in board.columns) {
        _columns[column.id] = column;
        _boardOfColumn[column.id] = board.id;
      }
    }
    for (final member in members) {
      _members[member.id] = member;
    }
  }
  final Json json;
  final List<BoardData> boards, archivedBoards;
  final List<LabelData> labels;
  final List<MemberData> members;
  final List<OrgData> organizations;
  final List<ContactData> contacts;
  final _boards = <String, BoardData>{}, _columns = <String, ColumnData>{}, _members = <String, MemberData>{}, _boardOfColumn = <String, String>{};

  String get id => json['id'];
  String get name => json['name'];
  String get role => json['role'];
  bool get canManage => role != 'member';
  int get seq => json['seq'];
  Json? get ai => json['ai'];
  BoardData? board(String? id) => _boards[id];
  ColumnData? column(String? id) => _columns[id];
  MemberData? member(String? id) => _members[id];
  String? boardOfColumn(String id) => _boardOfColumn[id];
  OrgData? organization(String? id) => organizations.where((item) => item.id == id).firstOrNull;
  ContactData? contact(String? id) => contacts.where((item) => item.id == id).firstOrNull;
}
