import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../core/i18n.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';
import 'create.dart';
import 'filter.dart';

class OrganizationRow extends StatelessWidget {
  const OrganizationRow(this.item, {super.key, this.onOpen});
  final OrgData item;
  final VoidCallback? onOpen;
  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: const EdgeInsets.only(left: 7, right: 2), onTap: () { onOpen?.call(); navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => OrganizationScreen(item.id))); },
    title: Text(item.name, style: context.type.titleSmall), subtitle: Text([t('orgKind.${item.kind}'), ?item.address].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis),
    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
      if (item.phone != null) IconButton(onPressed: () => call(item.phone!), tooltip: '${t('call')}: ${item.name}', icon: const Icon(LucideIcons.phone, size: 19)),
      if (item.hasPlace) IconButton(onPressed: () => directions(item), tooltip: '${t('directions')}: ${item.name}', icon: const Icon(LucideIcons.mapPin, size: 19)),
    ]),
  );
}

class ContactRow extends StatelessWidget {
  const ContactRow(this.contact, {super.key});
  final ContactData contact;
  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: const EdgeInsets.only(left: 7, right: 2), leading: Avatar(id: contact.id, name: contact.name, size: 34), title: Text(contact.name), subtitle: contact.title == null ? null : Text(contact.title!), onTap: () => editContact(context, contact.organizationId, contact),
    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
      if (contact.email != null) IconButton(onPressed: () => openUrl(Uri(scheme: 'mailto', path: contact.email)), tooltip: '${t('email')}: ${contact.name}', icon: const Icon(LucideIcons.mail, size: 19)),
      if (contact.phone != null) IconButton(onPressed: () => call(contact.phone!), tooltip: '${t('call')}: ${contact.name}', icon: const Icon(LucideIcons.phone, size: 19)),
    ]),
  );
}

class OrganizationsScreen extends StatefulWidget {
  const OrganizationsScreen({super.key});
  @override
  State<OrganizationsScreen> createState() => _OrganizationsScreenState();
}
class _OrganizationsScreenState extends State<OrganizationsScreen> {
  String _word = '';
  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: session, builder: (context, _) {
    final all = ws.organizations, word = fold(_word), found = all.where((item) => fold(item.name).contains(word)).toList(), alone = ws.contacts.where((item) => item.organizationId == null).toList(), people = alone.where((item) => fold(item.name).contains(word)).toList();
    return Scaffold(
      appBar: AppBar(title: Text(t('organizations')), actions: [IconButton(tooltip: t('newContact'), icon: const Icon(LucideIcons.userPlus), onPressed: () => editContact(context, null)), IconButton(tooltip: t('newOrganization'), icon: const Icon(LucideIcons.plus), onPressed: () => editOrganization(context))]),
      body: all.isEmpty && alone.isEmpty ? Empty(t('orgEmpty'), hint: t('orgEmptyHint'), action: t('newOrganization'), onAction: () => editOrganization(context)) : Reading(child: ListView(padding: const EdgeInsets.only(bottom: 12), children: [
        Padding(padding: const EdgeInsets.fromLTRB(6, 0, 6, 5), child: TextField(onChanged: (value) => setState(() => _word = value.trim()), decoration: InputDecoration(hintText: t('find'), prefixIcon: const Icon(LucideIcons.search, size: 19)))),
        if (found.isEmpty && people.isEmpty) Empty(t('nothingFound')),
        if (found.isNotEmpty) Panel(child: Lines([for (final item in found) OrganizationRow(item)])),
        if (people.isNotEmpty) ...[Heading(t('looseContacts')), Panel(child: Lines([for (final contact in people) ContactRow(contact, key: ValueKey(contact.id))]))],
      ])),
    );
  });
}

class OrganizationScreen extends StatelessWidget {
  const OrganizationScreen(this.id, {super.key});
  final String id;
  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: session, builder: (context, _) {
    final item = ws.organization(id);
    if (item == null) return Scaffold(appBar: AppBar(), body: Empty(t('errors.not_found')));
    final people = ws.contacts.where((contact) => contact.organizationId == id).toList();
    Widget info(IconData icon, String text, VoidCallback run) => ListTile(leading: Icon(icon, size: 20, color: context.shades.muted), title: Text(text), onTap: run);
    return Scaffold(
      appBar: AppBar(title: Text(item.name), titleSpacing: 0, actions: [IconButton(tooltip: t('edit'), icon: const Icon(LucideIcons.pencil, size: 20), onPressed: () => editOrganization(context, item))]),
      floatingActionButton: FloatingActionButton.extended(onPressed: () => createCard(context, organizationId: id), icon: const Icon(LucideIcons.plus), label: Text(t('addCard')), backgroundColor: context.colors.primary, foregroundColor: context.colors.onPrimary),
      body: Reading(width: 1080, child: ListView(padding: const EdgeInsets.only(bottom: 76), children: [Halves(main: [
        Panel(child: Lines([
          ListTile(leading: Icon(LucideIcons.building2, size: 20, color: context.shades.muted), title: Text(t('orgKind.${item.kind}'))),
          if (item.phone != null) info(LucideIcons.phone, item.phone!, () => call(item.phone!)),
          if (item.email != null) info(LucideIcons.mail, item.email!, () => openUrl(Uri(scheme: 'mailto', path: item.email))),
          if (item.hasPlace) info(LucideIcons.mapPin, item.address ?? t('directions'), () => directions(item)),
          if (item.notes != null) Padding(padding: const EdgeInsets.all(8), child: SelectableText(item.notes!)),
        ])),
        Heading(t('contacts'), trailing: TextButton.icon(onPressed: () => editContact(context, id), icon: const Icon(LucideIcons.plus, size: 18), label: Text(t('addContact')))),
        if (people.isNotEmpty) Panel(child: Lines([for (final contact in people) ContactRow(contact, key: ValueKey(contact.id))])),
        ], side: [
        Heading(t('openCards')),
        Watch(CardFilter(orgs: {id}, sort: 'due').path(session.base), builder: (context, data, _) {
          final cards = (data['cards'] as List).cast<Json>().map(CardData.new).toList();
          return cards.isEmpty ? Padding(padding: const EdgeInsets.symmetric(horizontal: 9), child: Text(t('noCards'), style: context.type.bodyMedium!.copyWith(color: context.shades.muted))) : Panel(child: Lines([for (final card in cards) CardRow(card)]));
        }),
      ])])),
    );
  });
}

/// A small form in a sheet. Saves with [save]; the sheet stays open when the server says no.
class _Form extends StatefulWidget {
  const _Form({required this.fields, required this.values, required this.save, this.kind, this.remove});
  final List<(String, String, TextInputType)> fields;
  final Json values;
  final String? kind;
  final Future<bool> Function(Json values) save;
  final Future<bool> Function()? remove;
  @override
  State<_Form> createState() => _FormState();
}
class _FormState extends State<_Form> {
  late final _boxes = {for (final (key, _, _) in widget.fields) key: TextEditingController(text: widget.values[key] as String?)};
  late String? _kind = widget.kind;
  bool _busy = false;
  @override
  void dispose() { for (final box in _boxes.values) box.dispose(); super.dispose(); }
  Future<void> _run(Future<bool> Function() work) async { setState(() => _busy = true); final ok = await work(); if (!mounted) return; setState(() => _busy = false); if (ok) Navigator.pop(context); }
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(8, 2, 8, 8), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    if (_kind != null) Padding(padding: const EdgeInsets.only(bottom: 5), child: Wrap(spacing: 4, children: [for (final kind in ['municipality', 'company', 'other']) Pick(t('orgKind.$kind'), on: kind == _kind, onTap: () => setState(() => _kind = kind))])),
    for (final (key, label, type) in widget.fields) Padding(padding: const EdgeInsets.only(bottom: 6), child: TextField(
      controller: _boxes[key], autofocus: key == 'name' && widget.values.isEmpty, keyboardType: type, minLines: 1, maxLines: key == 'notes' || key == 'address' ? 4 : 1, textCapitalization: type == TextInputType.emailAddress ? TextCapitalization.none : key == 'name' ? TextCapitalization.words : TextCapitalization.sentences, decoration: InputDecoration(labelText: label),
    )),
    FilledButton(onPressed: _busy ? null : () { if (_boxes['name']!.text.trim().isEmpty) return; _run(() => widget.save({for (final MapEntry(:key, value: box) in _boxes.entries) key: box.text.trim().isEmpty ? null : box.text.trim(), 'kind': ?_kind})); }, child: Text(t('save'))),
    if (widget.remove != null) TextButton(style: TextButton.styleFrom(foregroundColor: context.colors.error), onPressed: _busy ? null : () => _run(widget.remove!), child: Text(t('delete'))),
  ]));
}

Future<void> editOrganization(BuildContext context, [OrgData? item]) => sheet<void>(context, title: t(item == null ? 'newOrganization' : 'edit'), builder: (inner) => _Form(
  values: item?.json ?? const {}, kind: item?.kind ?? 'municipality',
  fields: [('name', t('name'), TextInputType.text), ('phone', t('phone'), TextInputType.phone), ('email', t('email'), TextInputType.emailAddress), ('address', t('address'), TextInputType.multiline), ('notes', t('notes'), TextInputType.multiline)],
  save: (values) async => await (item == null ? send('POST', '/organizations', values) : send('PATCH', '/organizations/${item.id}', values)) != null,
  remove: item == null ? null : () async {
    if (!await confirm(inner, title: '${t('delete')}: ${item.name}', text: t('deleteOrgAsk'), action: t('delete')) || await send('DELETE', '/organizations/${item.id}') == null) return false;
    if (inner.mounted) navigator.currentState!.popUntil((route) => route is! ModalBottomSheetRoute);
    navigator.currentState!.pop();
    return false;
  },
));

Future<void> editContact(BuildContext context, String? organizationId, [ContactData? item]) => sheet<void>(context, title: t(item == null ? 'newContact' : 'edit'), builder: (inner) => _Form(
  values: item?.json ?? const {}, fields: [('name', t('name'), TextInputType.name), ('title', t('role'), TextInputType.text), ('phone', t('phone'), TextInputType.phone), ('email', t('email'), TextInputType.emailAddress)],
  save: (values) async => await (item == null ? send('POST', organizationId == null ? '/contacts' : '/organizations/$organizationId/contacts', values) : send('PATCH', '/contacts/${item.id}', values)) != null,
  remove: item == null ? null : () async => await confirm(inner, title: '${t('delete')}: ${item.name}', action: t('delete')) && await send('DELETE', '/contacts/${item.id}') != null,
));
