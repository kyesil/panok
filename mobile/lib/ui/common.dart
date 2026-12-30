import 'dart:async';

import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/dates.dart';
import '../core/i18n.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import 'card.dart';
import 'status.dart';

final accounts = Accounts();
final navigator = GlobalKey<NavigatorState>();
final messenger = GlobalKey<ScaffoldMessengerState>();
Session get session => accounts.session!;
Workspace get ws => session.workspace!;

String placeOf(Account account) => account.onPhone ? t('onThisPhone') : account.server.host;
bool get onPhone => session.account.onPhone;

/* ---- telling people things ------------------------------------------------ */
String errorText(Object error) {
  final key = 'errors.${error is ApiError ? error.code : 'server_error'}';
  return t(hasText(key) ? key : 'errors.server_error');
}

void toast(String text, {String? action, VoidCallback? run}) {
  messenger.currentState
    ?..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text, maxLines: 4, overflow: TextOverflow.ellipsis), duration: Duration(seconds: action == null ? 4 : 8), persist: false, action: action == null ? null : SnackBarAction(label: action, onPressed: run!)));
}

/// Runs a change and says why when it fails. Null means it did not happen.
Future<T?> attempt<T extends Object>(Future<T?> Function() work) async {
  try {
    return await work();
  } on Exception catch (error) {
    toast(errorText(error));
    return null;
  }
}
Future<dynamic> send(String method, String path, [Object? body]) => attempt<Object>(() async => await session.send(method, path, body) as Object? ?? true);

Future<bool> confirm(BuildContext context, {required String title, String? text, required String action, String? stay, bool danger = true}) async => await showDialog<bool>(
  context: context,
  builder: (context) => AlertDialog(
    title: Text(title), content: text == null ? null : Text(text),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context, false), child: Text(stay ?? t('cancel'))),
      FilledButton(onPressed: () => Navigator.pop(context, true), style: danger ? FilledButton.styleFrom(backgroundColor: context.colors.error, foregroundColor: context.colors.onError) : null, child: Text(action)),
    ],
  ),
) ?? false;

/// Asks for one line of text. Null when it was closed or left empty.
Future<String?> askText(BuildContext context, {required String title, String start = '', String? hint, String? action, int max = 120}) async {
  final box = TextEditingController(text: start);
  final value = await sheet<String>(context, title: title, builder: (context) => Padding(
    padding: const EdgeInsets.fromLTRB(8, 2, 8, 8),
    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextField(controller: box, autofocus: true, maxLength: max, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(hintText: hint, counterText: ''), onSubmitted: (value) => Navigator.pop(context, value)),
      const SizedBox(height: 6),
      FilledButton(onPressed: () => Navigator.pop(context, box.text), child: Text(action ?? t('save'))),
    ]),
  ));
  return value == null || value.trim().isEmpty ? null : value.trim();
}

Future<T?> sheet<T>(BuildContext context, {required String title, required WidgetBuilder builder, bool tall = false, /** Off where a swipe would take away something typed. */ bool drag = true}) => showModalBottomSheet<T>(
  context: context, enableDrag: drag, isScrollControlled: true, useSafeArea: true,
  builder: (context) => Padding(
    padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
    child: ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * (tall ? .9 : .78), minHeight: tall ? MediaQuery.sizeOf(context).height * .6 : 0),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        ExcludeSemantics(child: Center(child: Container(width: 32, height: 4, margin: const EdgeInsets.symmetric(vertical: 8), decoration: BoxDecoration(color: context.shades.line, borderRadius: BorderRadius.circular(2))))),
        Padding(padding: const EdgeInsets.fromLTRB(12, 0, 12, 5), child: Semantics(header: true, child: Text(title, style: context.type.titleLarge))),
        Flexible(child: SingleChildScrollView(child: SafeArea(top: false, child: builder(context)))),
      ]),
    ),
  ),
);

/// From this width on there is room beside the content: a tablet, or a phone on its side.
bool isWide(BuildContext context) => MediaQuery.sizeOf(context).width >= 600;

/// Room for two columns: a tablet on its side, or a large one upright.
bool isRoomy(BuildContext context) => MediaQuery.sizeOf(context).width >= 840;

/// Keeps lists and texts readable on a tablet: in the middle, never wider than [width].
class Reading extends StatelessWidget {
  const Reading({super.key, this.width = 760, required this.child});
  final double width;
  final Widget child;
  @override
  Widget build(BuildContext context) => Align(alignment: Alignment.topCenter, child: ConstrainedBox(constraints: BoxConstraints(maxWidth: width), child: child));
}

/// Two parts of a page: below each other, or side by side where there is room.
/// The same widgets in both, so turning the tablet keeps a half-written comment.
class Halves extends StatelessWidget {
  const Halves({super.key, required this.main, required this.side});
  final List<Widget> main, side;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, room) {
    final all = room.maxWidth, first = isRoomy(context) && side.isNotEmpty ? (all * .56).floorToDouble() : all;
    return Wrap(children: [
      for (final (width, part) in [(first, main), (first == all ? all : all - first, side)]) SizedBox(width: width, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: part)),
    ]);
  });
}

/// As many equal columns as fit, each at least [min] wide.
class Tiles extends StatelessWidget {
  const Tiles({super.key, this.min = 300, this.gap = 5, required this.children});
  final double min, gap;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, room) {
    final count = ((room.maxWidth + gap) / (min + gap)).floor().clamp(1, 4);
    return Wrap(spacing: gap, runSpacing: gap, children: [for (final child in children) SizedBox(width: ((room.maxWidth - gap * (count - 1)) / count).floorToDouble(), child: child)]);
  });
}

Future<void> openUrl(Uri uri) async {
  if (!await launchUrl(uri, mode: LaunchMode.externalApplication).catchError((_) => false)) toast(t('errors.server_error'));
}
void call(String phone) => unawaited(openUrl(Uri(scheme: 'tel', path: phone.replaceAll(RegExp(r'[^\d+]'), ''))));
void directions(OrgData place) => unawaited(openUrl(Uri.https('www.google.com', '/maps/dir/', {'api': '1', 'destination': place.lat != null && place.lng != null ? '${place.lat},${place.lng}' : [place.name, ?place.address].join(', ')})));

/* ---- live data --------------------------------------------------------------- */
typedef WatchBuilder = Widget Function(BuildContext context, dynamic data, Resource item);

/// Shows something the server knows and keeps it current while it is on screen.
class Watch extends StatefulWidget {
  const Watch(this.path, {super.key, required this.builder, this.waiting});
  final String path;
  final WatchBuilder builder;
  final Widget? waiting;
  @override
  State<Watch> createState() => _WatchState();
}

class _WatchState extends State<Watch> {
  late Session _from = session;
  late Resource _item;
  dynamic _last;
  @override
  void initState() { super.initState(); _attach(); }
  void _attach() { _from = session; _item = _from.resource(widget.path)..addListener(_changed); _from.watch(_item); }
  void _detach() { _item.removeListener(_changed); _from.unwatch(_item); }
  void _changed() { if (mounted) setState(() {}); }
  @override
  void didUpdateWidget(Watch old) { super.didUpdateWidget(old); if (old.path != widget.path || (accounts.session != null && _from != accounts.session)) { _detach(); _attach(); } }
  @override
  void dispose() { _detach(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    // Another filter keeps the last answer on screen until its own arrives.
    final data = _item.data ?? (_item.error == null ? _last : null);
    if (data != null) { _last = data; return widget.builder(context, data, _item); }
    // Parts that came later: a server of one's own may not have them yet.
    if (_item.error?.status == 404 && RegExp(r'/(files\?.*|ai/talks|summaries|events\?.*)$').hasMatch(widget.path)) return Empty(t('serverTooOld'));
    if (_item.error != null) return Empty(errorText(_item.error!), action: t('retry'), onAction: _item.refresh);
    return widget.waiting ?? const Bones();
  }
}

class Bones extends StatelessWidget {
  const Bones({super.key, this.rows = 6});
  final int rows;
  @override
  Widget build(BuildContext context) => Semantics(label: t('loading'), // Cut off where the screen ends, on a low one too.
    child: SingleChildScrollView(physics: const NeverScrollableScrollPhysics(),
    padding: const EdgeInsets.all(8),
    child: Column(children: [for (var i = 0; i < rows; i++) Container(height: 68, margin: const EdgeInsets.only(bottom: 4), decoration: BoxDecoration(color: context.colors.onSurface.withValues(alpha: .06), borderRadius: BorderRadius.circular(10)))]),
  ));
}

class Empty extends StatelessWidget {
  const Empty(this.title, {super.key, this.hint, this.action, this.onAction});
  final String title;
  final String? hint, action;
  final VoidCallback? onAction;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 22),
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      Text(title, textAlign: TextAlign.center, style: context.type.titleMedium),
      if (hint != null) Padding(padding: const EdgeInsets.only(top: 3), child: Text(hint!, textAlign: TextAlign.center, style: context.type.bodyMedium!.copyWith(color: context.shades.muted))),
      if (action != null) Padding(padding: const EdgeInsets.only(top: 8), child: OutlinedButton(onPressed: onAction, child: Text(action!))),
    ]),
  );
}

/* ---- small parts --------------------------------------------------------------- */
class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.margin = const EdgeInsets.symmetric(horizontal: 6)});
  final Widget child;
  final EdgeInsets margin;
  @override
  Widget build(BuildContext context) => Container(
    margin: margin,
    decoration: BoxDecoration(borderRadius: BorderRadius.circular(12), boxShadow: context.shades.dark ? null : const [BoxShadow(color: Color(0x1A161E18), blurRadius: 2, offset: Offset(0, 1))]),
    child: Material(color: context.colors.surface, borderRadius: BorderRadius.circular(12), clipBehavior: Clip.antiAlias, child: child),
  );
}

class Lines extends StatelessWidget {
  const Lines(this.children, {super.key});
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (final (i, child) in children.indexed) ...[if (i > 0) Divider(color: context.shades.line.withValues(alpha: .7)), child]]);
}

class Heading extends StatelessWidget {
  const Heading(this.text, {super.key, this.count, this.color, this.trailing});
  final String text;
  final int? count;
  final Color? color;
  final Widget? trailing;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(9, 10, 6, 4),
    child: Row(children: [
      Expanded(child: Row(children: [
        Flexible(child: Semantics(header: true, child: Text(text, style: context.type.titleMedium!.copyWith(color: color)))),
      if (count != null) Padding(padding: const EdgeInsets.only(left: 4), child: Text('$count', style: context.type.bodyMedium!.copyWith(color: context.shades.muted))),
      ])),
      ?trailing,
    ]),
  );
}

const _personHues = ['sage', 'lagoon', 'sky', 'slate', 'rose', 'apricot', 'sand', 'olive'];
class Avatar extends StatelessWidget {
  const Avatar({super.key, required this.id, required this.name, this.size = 28, this.ring = false});
  final String? id;
  final String name;
  final double size;
  final bool ring;
  @override
  Widget build(BuildContext context) {
    if (id == null) return Image.asset('assets/brand/mark.png', width: size, height: size, semanticLabel: 'Panok');
    final hue = context.hue(_personHues[id!.codeUnits.fold(0, (sum, unit) => (sum * 31 + unit) & 0xFFFFFF) % 8]);
    return Semantics(label: name, excludeSemantics: true, child: Container(
      width: size, height: size, alignment: Alignment.center,
      decoration: BoxDecoration(color: hue.ground, shape: BoxShape.circle, border: ring ? Border.all(color: context.colors.surface, width: 1.5) : null),
      child: Text(initials(name), textScaler: TextScaler.noScaling, style: TextStyle(fontSize: size * .38, fontWeight: FontWeight.w600, color: hue.ink, height: 1)),
    ));
  }
}

class Avatars extends StatelessWidget {
  const Avatars(this.ids, {super.key, this.size = 24});
  final List<String> ids;
  final double size;
  @override
  Widget build(BuildContext context) {
    final people = [for (final id in ids) ?ws.member(id)];
    if (people.isEmpty) return const SizedBox();
    final shown = people.take(3).toList();
    return Row(mainAxisSize: MainAxisSize.min, children: [
      for (final (i, person) in shown.indexed) Transform.translate(offset: Offset(-5.0 * i, 0), child: Avatar(id: person.id, name: person.name, size: size, ring: true)),
      if (people.length > 3) Text('+${people.length - 3}', style: context.type.bodySmall),
    ]);
  }
}

class Chip2 extends StatelessWidget {
  const Chip2({super.key, required this.text, this.lead, required this.hue, this.icon, this.struck = false});
  final String text;
  final String? lead;
  final Hue hue;
  final IconData? icon;
  final bool struck;
  @override
  Widget build(BuildContext context) {
    final style = context.type.labelMedium!.copyWith(color: hue.ink, decoration: struck ? TextDecoration.lineThrough : null);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 2),
      decoration: BoxDecoration(color: hue.ground, borderRadius: BorderRadius.circular(6)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icon != null) Padding(padding: const EdgeInsets.only(right: 2), child: Icon(icon, size: 12, color: hue.ink)),
        if (lead != null) Flexible(child: Text('$lead · ', maxLines: 1, overflow: TextOverflow.ellipsis, style: style.copyWith(fontWeight: FontWeight.w400))),
        Flexible(flex: 2, child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: style)),
      ]),
    );
  }
}

class ColumnChip extends StatelessWidget {
  const ColumnChip(this.card, {super.key, this.board = true});
  final CardData card;
  final bool board;
  @override
  Widget build(BuildContext context) {
    final here = ws.column(card.columnId), parent = ws.board(card.boardId);
    return Chip2(text: here?.name ?? '', lead: board ? parent?.name : null, hue: context.hue(parent?.color), icon: here?.kind == 'done' ? LucideIcons.check : null, struck: here?.kind == 'cancelled');
  }
}

class LabelChips extends StatelessWidget {
  const LabelChips(this.ids, {super.key});
  final List<String> ids;
  @override
  Widget build(BuildContext context) => Wrap(spacing: 2, runSpacing: 2, children: [for (final label in ws.labels) if (ids.contains(label.id)) Chip2(text: label.name, hue: context.hue(label.color))]);
}

class DueChip extends StatelessWidget {
  const DueChip(this.card, {super.key});
  final CardData card;
  @override
  Widget build(BuildContext context) {
    final due = card.dueAt;
    if (due == null) return const SizedBox();
    final open = ws.column(card.columnId)?.kind == 'normal', late = open && isLate(card), soon = open && !late && dayDistance(due) == 0;
    final color = late ? context.colors.error : soon ? context.shades.warning : context.shades.muted;
    final text = dueText(due, card.dueHasTime);
    return Semantics(label: late ? '${t('overdue')}: $text' : text, excludeSemantics: true, child: Container(
      padding: late ? const EdgeInsets.symmetric(horizontal: 3, vertical: 2) : null,
      decoration: late ? BoxDecoration(color: color.withValues(alpha: .1), borderRadius: BorderRadius.circular(6)) : null,
      child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(LucideIcons.calendarClock, size: 14, color: color), const SizedBox(width: 2), Text(text, style: context.type.labelMedium!.copyWith(color: color))]),
    ));
  }
}

class Counts extends StatelessWidget {
  const Counts(this.card, {super.key, this.text = true});
  final CardData card;
  /// The sign for a description, where its words are not on show.
  final bool text;
  @override
  Widget build(BuildContext context) {
    Widget one(IconData icon, String text, {Color? color}) => Row(mainAxisSize: MainAxisSize.min, children: [Icon(icon, size: 14, color: color ?? context.shades.muted), if (text.isNotEmpty) Padding(padding: const EdgeInsets.only(left: 2), child: Text(text, style: context.type.labelMedium!.copyWith(color: color ?? context.shades.muted)))]);
    return Wrap(spacing: 5, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
      if (text && card.hasDescription) one(LucideIcons.textAlignStart, ''),
      if (card.subtasksTotal > 0) one(LucideIcons.listChecks, '${card.subtasksDone}/${card.subtasksTotal}', color: card.subtasksDone == card.subtasksTotal ? context.shades.success : null),
      if (card.commentCount > 0) one(LucideIcons.messageSquare, '${card.commentCount}'),
      if (card.fileCount > 0) one(LucideIcons.paperclip, '${card.fileCount}'),
    ]);
  }
}

String lastState(CardData card) {
  final last = card.lastActivity;
  if (last == null) return ago(card.lastActivityAt);
  final what = describeLine(last['type'], (last['data'] as Map).cast<String, dynamic>());
  return '${'${last['actor'] ?? 'Panok'}'.split(' ').first} $what · ${ago(card.lastActivityAt)}';
}

/// Whom it is for: the institution, the person there, or either alone.
String? forWhom(CardData card) {
  final parts = [?ws.organization(card.organizationId)?.name, ?ws.contact(card.contactId)?.name];
  return parts.isEmpty ? null : parts.join(' · ');
}

/// A card as a line: the home queue, the card list and a board's list view.
class CardRow extends StatelessWidget {
  const CardRow(this.card, {super.key, this.board = true, this.column = true, this.onOpen});
  final CardData card;
  final bool board, column;
  final VoidCallback? onOpen;
  @override
  Widget build(BuildContext context) {
    final whose = forWhom(card);
    final people = [for (final id in card.assigneeIds) ?ws.member(id)?.name.split(' ').first], who = people.isEmpty ? null : people.length == 1 ? people.first : '${people.first} +${people.length - 1}';
    // Only when it has something to say: a line of its own is not worth an empty card.
    final foot = card.dueAt != null || who != null || card.subtasksTotal > 0 || card.commentCount > 0 || card.fileCount > 0;
    return InkWell(
      onTap: () { onOpen?.call(); openCard(card.id); },
      child: Stack(children: [Padding(padding: const EdgeInsets.fromLTRB(2, 2, 2, 7), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        CardSign(card),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.only(top: 7, right: 42), child: Text(card.title, style: context.type.titleSmall!.copyWith(fontWeight: FontWeight.w500))),
          if (column || whose != null) Padding(padding: const EdgeInsets.only(top: 3, right: 4), child: Wrap(spacing: 4, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
            if (column) ColumnChip(card, board: board),
            if (whose != null) Text(whose, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.labelMedium),
          ])),
          Padding(padding: const EdgeInsets.only(top: 3, right: 4), child: Row(children: [
            Flexible(child: Text(lastState(card), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodySmall)),
            if (card.hasDescription) Padding(padding: const EdgeInsets.only(left: 5), child: Icon(LucideIcons.textAlignStart, size: 14, color: context.shades.muted)),
          ])),
          if (foot) Padding(padding: const EdgeInsets.only(top: 4, right: 4), child: Wrap(spacing: 5, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [if (card.dueAt != null) DueChip(card), if (who != null) Text(who, style: context.type.labelMedium), Counts(card, text: false)])),
        ])),
      ])),
        Positioned(top: 0, right: 0, child: IconButton(onPressed: () => cardMenu(context, card), tooltip: '${t('more')}: ${card.title}', icon: Icon(LucideIcons.ellipsis, size: 19, color: context.shades.muted), constraints: const BoxConstraints(minWidth: 44, minHeight: 40), padding: EdgeInsets.zero, style: IconButton.styleFrom(minimumSize: const Size(44, 40), tapTargetSize: MaterialTapTargetSize.shrinkWrap))),
      ]),
    );
  }
}

/* ---- what can be done to a card --------------------------------------------------- */
void openCard(String id) {
  navigator.currentState!.push(MaterialPageRoute<void>(settings: RouteSettings(name: '/c/$id'), builder: (_) => CardScreen(id)));
}

/// The way to a card for someone else, through the phone's own share sheet. A card kept only on this phone has none.
Future<void> shareCard(BuildContext context, CardData card) async {
  final link = '${session.account.server.resolve('/ui/w/${ws.id}/c/${card.id}')}', box = context.findRenderObject() as RenderBox?;
  try {
    // An iPad wants to know where its bubble points.
    await SharePlus.instance.share(ShareParams(text: '${card.title}\n$link', subject: card.title, sharePositionOrigin: box == null || !box.hasSize ? null : box.localToGlobal(Offset.zero) & box.size));
  } catch (_) {
    await Clipboard.setData(ClipboardData(text: link));
    toast(t('copied'));
  }
}

/// Behind the three dots of a line: what can be done without opening the card.
/// [order] adds its place in the column, where that is on show.
Future<void> cardMenu(BuildContext context, CardData card, {bool order = false}) {
  final organization = ws.organization(card.organizationId), contact = ws.contact(card.contactId);
  final phone = contact?.phone ?? organization?.phone, whom = contact?.phone != null ? contact!.name : organization?.name, watching = card.watcherIds.contains(session.userId);
  final line = order ? session.orderOf(card.columnId) : const <String>[], at = line.indexOf(card.id);
  return sheet<void>(context, title: card.title, builder: (inner) {
    Widget item(IconData icon, String text, VoidCallback run, {String? under, Color? color}) => ListTile(leading: Icon(icon, size: 20, color: color), title: Text(text), subtitle: under == null ? null : Text(under, maxLines: 1, overflow: TextOverflow.ellipsis), onTap: () { Navigator.pop(inner); run(); });
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (!card.archived) ...[
        Heading(t('status')),
        for (final column in ws.board(card.boardId)?.columns ?? const <ColumnData>[]) _statusLine(context, inner, card, column),
        const Divider(height: 9),
      ],
      if (phone != null) item(LucideIcons.phone, t('call'), () => call(phone), under: whom),
      if (organization != null && organization.hasPlace) item(LucideIcons.mapPin, t('directions'), () => directions(organization), under: organization.name),
      if (!onPhone) item(LucideIcons.share2, t('shareLink'), () { if (context.mounted) shareCard(context, card); }),
      item(watching ? LucideIcons.eyeOff : LucideIcons.eye, t(watching ? 'unfollow' : 'follow'), () => patchCard(card, {'watching': !watching}, {'watcherIds': watching ? (card.watcherIds.toList()..remove(session.userId)) : [...card.watcherIds, session.userId]})),
      if (card.archived) item(LucideIcons.archiveRestore, t('restore'), () => patchCard(card, {'archived': false}, {'archivedAt': null}))
      else item(LucideIcons.archive, t('archive'), () async {
        if (await patchCard(card, {'archived': true}, const {})) toast(t('archivedToast'), action: t('undo'), run: () => send('PATCH', '/cards/${card.id}', {'archived': false}));
      }),
      if (at >= 0 && line.length > 1) ...[
        Heading(t('reorder')),
        Padding(padding: const EdgeInsets.fromLTRB(12, 0, 12, 10), child: Wrap(spacing: 4, runSpacing: 4, children: [
          for (final (name, icon, before, can) in [
            ('toTop', LucideIcons.arrowUpToLine, line.first, at > 0), ('moveUp', LucideIcons.arrowUp, at > 0 ? line[at - 1] : null, at > 0),
            ('moveDown', LucideIcons.arrowDown, at + 2 < line.length ? line[at + 2] : null, at < line.length - 1), ('toBottom', LucideIcons.arrowDownToLine, null, at < line.length - 1),
          ]) OutlinedButton.icon(onPressed: can ? () { Navigator.pop(inner); moveCard(card, card.columnId, before); } : null, icon: Icon(icon, size: 18), label: Text(t(name))),
        ])),
      ],
    ]);
  });
}

Widget _statusLine(BuildContext context, BuildContext inner, CardData card, ColumnData column) {
  final here = column.id == card.columnId;
  return ListTile(
    dense: true, visualDensity: const VisualDensity(vertical: -1), selected: here, selectedColor: context.colors.onSurface, selectedTileColor: context.colors.onSurface.withValues(alpha: .06),
    leading: StageDisc(card.boardId, column.id), title: Text(column.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.bodyLarge!.copyWith(fontWeight: here ? FontWeight.w600 : null)),
    trailing: here ? Icon(LucideIcons.check, size: 18, color: context.colors.primary, semanticLabel: t('nowHere')) : null,
    onTap: here ? null : () { Navigator.pop(inner); if (context.mounted) askStatus(context, card, column.id); },
  );
}

/// Moves on screen at once, then on the server, and offers the way back.
Future<void> moveCard(CardData card, String columnId, String? beforeId) async {
  final from = card.columnId, to = ws.column(columnId), order = session.orderOf(from), at = order.indexOf(card.id);
  if (to == null || beforeId == card.id || (from == columnId && at >= 0 && beforeId == order.elementAtOrNull(at + 1))) return;
  final here = session, title = card.title;
  final restore = here.placeCard(card.id, {'columnId': columnId, 'boardId': ws.boardOfColumn(columnId), 'completedAt': to.kind == 'done' ? DateTime.now().toUtc().toIso8601String() : null}, beforeId);
  unawaited(HapticFeedback.lightImpact());
  final result = await attempt<Object>(() async => await here.send('POST', '/cards/${card.id}/move', {'columnId': columnId, 'beforeId': beforeId, 'fromColumnId': from}));
  if (result is! Map) return restore();
  toast(from == columnId ? t('reordered', title) : t('moved', title, to.name), action: t('undo'), run: () async {
    // Refused by the server when a colleague has touched the card since.
    if (await attempt<Object>(() async => await here.send('POST', '/cards/${card.id}/move', {...(result['was'] as Map).cast<String, dynamic>(), 'version': result['version']})) != null) toast(t('undone'));
  });
}

Future<bool> patchCard(CardData card, Json changes, [Json? show]) async {
  final restore = session.patchCard(card.id, show ?? changes);
  final ok = await send('PATCH', '/cards/${card.id}', changes) != null;
  if (!ok) restore();
  return ok;
}

/// People and labels travel as what was added and removed, so a colleague's choice made at the same moment stays.
Future<bool> chooseFor(CardData card, String key, Set<String> next) {
  final now = {...(key == 'assigneeIds' ? card.assigneeIds : card.labelIds)};
  final added = next.difference(now).toList(), removed = now.difference(next).toList();
  if (added.isEmpty && removed.isEmpty) return Future.value(true);
  return patchCard(card, key == 'assigneeIds' ? {'assign': added, 'unassign': removed} : {'addLabels': added, 'removeLabels': removed}, {key: next.toList()});
}

/// Says that something is still on its way. Nothing is shown when all is well.
class SyncLine extends StatelessWidget {
  const SyncLine({super.key});
  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: Listenable.merge([accounts, session.api.waiting]), builder: (context, _) {
    final waiting = accounts.session?.api.waiting.value ?? 0;
    if (waiting == 0 && !accounts.moving) return const SizedBox(width: double.infinity);
    return Semantics(liveRegion: true, child: Padding(padding: const EdgeInsets.fromLTRB(8, 0, 8, 4), child: Row(children: [
      if (accounts.moving) const SizedBox.square(dimension: 15, child: CircularProgressIndicator(strokeWidth: 2)) else Icon(LucideIcons.cloudUpload, size: 17, color: context.shades.muted),
      const SizedBox(width: 4), Expanded(child: Text(accounts.moving ? t('bringing') : t('waitingToSend', waiting), style: context.type.bodySmall)),
    ])));
  });
}

Future<bool> askSignOut(BuildContext context) => confirm(context, title: t('signOut'), text: session.api.waiting.value > 0 ? t('signOutUnsent', session.api.waiting.value) : t('signOutAsk'), action: t('signOut'), danger: session.api.waiting.value > 0);

/// Something typed that did not reach the server. It waits here, apart from what is being typed next.
class Unsaved extends StatelessWidget {
  const Unsaved(this.text, {super.key, required this.onRetry, required this.onDiscard});
  final String text;
  final VoidCallback onRetry, onDiscard;
  @override
  Widget build(BuildContext context) => Semantics(liveRegion: true, child: Container(
    margin: const EdgeInsets.fromLTRB(4, 0, 4, 3), padding: const EdgeInsets.fromLTRB(6, 4, 2, 0),
    decoration: BoxDecoration(color: Color.alphaBlend(context.colors.error.withValues(alpha: .1), context.colors.surface), borderRadius: BorderRadius.circular(10)),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text.rich(TextSpan(children: [TextSpan(text: '${t('notSaved')}: ', style: TextStyle(color: context.colors.error, fontWeight: FontWeight.w600)), TextSpan(text: text)])),
      Row(children: [TextButton(onPressed: onRetry, child: Text(t('retry'))), TextButton(onPressed: onDiscard, child: Text(t('discard')))]),
    ]),
  ));
}
