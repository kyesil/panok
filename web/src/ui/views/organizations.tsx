import { ArrowLeft, Building2, Mail, MapPin, Phone, Plus, Trash2 } from "lucide";
import { useState } from "react";
import { useLocation } from "wouter";
import type { Contact, Organization } from "../api";
import { useCards, usePath, useS, useSend, useWs } from "../data";
import { Avatar, Confirm, Dialog, DialogHead, Empty, Field, Icon, IconButton, KeepOpen, Select } from "../parts/base";
import { CardRow, CardRows, mapsLink } from "../parts/card";
import { fold } from "../parts/dates";
import { toast } from "../parts/toast";
import { Head, useShell } from "./head";

const tel = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

export function OrganizationsView({ id }: { id?: string }) {
  const s = useS();
  const { ws } = useWs();
  const path = usePath();
  const send = useSend();
  const [, navigate] = useLocation();
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [person, setPerson] = useState<Contact | "new" | null>(null);
  const loose = ws.contacts.filter((contact) => !contact.organizationId && fold(contact.name).includes(fold(text.trim())));
  const chosen = ws.organizations.find((item) => item.id === id);
  const shown = ws.organizations.filter((item) => fold(`${item.name} ${ws.contacts.filter((contact) => contact.organizationId === item.id).map((contact) => contact.name).join(" ")}`).includes(fold(text.trim())));
  return (
    <>
      <Head title={id && chosen ? <span><span className="md:hidden">{chosen.name}</span><span className="max-md:hidden">{s.organizations}</span></span> : s.organizations} before={id && <span className="md:hidden"><IconButton of={ArrowLeft} label={s.back} onClick={() => navigate(path("/organizations"))} className="-ml-2" /></span>} />
      <div className="grid gap-6 px-2.5 pb-10 md:grid-cols-[18rem_minmax(0,1fr)] md:px-6">
        <div className={id ? "max-md:hidden" : ""}>
          <div className="mb-3 flex gap-2"><input type="search" className="input input-sm max-md:input-md min-w-0 flex-1" placeholder={s.find} aria-label={s.find} value={text} onChange={(event) => setText(event.target.value)} /><button type="button" className="btn btn-sm max-md:btn-md" onClick={() => setAdding(true)}><Icon of={Plus} size={16} />{s.add}</button></div>
          {shown.length > 0 ? <ul className="divide-y divide-line/70 overflow-hidden rounded-box bg-base-100 shadow-card">{shown.map((item) => (
            <li key={item.id}><button type="button" aria-current={item.id === id ? "page" : undefined} className={`flex w-full items-center gap-3 px-3 py-2.5 text-left focus-visible:-outline-offset-2 ${item.id === id ? "bg-primary/10" : "hover:bg-base-200/70"}`} onClick={() => navigate(path(`/organizations/${item.id}`))}>
              <Icon of={Building2} className="text-muted" /><span className="min-w-0"><span className="block truncate font-medium">{item.name}</span><span className="block truncate text-xs text-muted">{s.orgKind[item.kind]}</span></span>
            </button></li>))}</ul> : <Empty title={ws.organizations.length ? s.none : s.orgEmpty} hint={ws.organizations.length ? undefined : s.orgEmptyHint} />}
          <section className="mt-6"><header className="mb-2 flex items-center justify-between gap-2"><h2 className="text-sm font-semibold">{s.looseContacts}</h2><button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => setPerson("new")}><Icon of={Plus} size={16} />{s.addContact}</button></header>
            <People people={loose} onOpen={setPerson} /></section>
        </div>
        {chosen && <Detail key={chosen.id} item={chosen} />}
      </div>
      {person && <ContactDialog organizationId={null} contact={person === "new" ? undefined : person} onClose={() => setPerson(null)} />}
      {adding && <Dialog label={s.newOrganization} onClose={() => setAdding(false)}><DialogHead title={s.newOrganization} onClose={() => setAdding(false)} />
        <OrganizationForm submit={s.create} onSave={async (value) => { const made = await send<{ id: string }>("POST", "/organizations", value); if (made) { setAdding(false); navigate(path(`/organizations/${made.id}`)); } }} /></Dialog>}
    </>
  );
}

function People({ people, onOpen }: { people: Contact[]; onOpen: (person: Contact) => void }) {
  const s = useS();
  if (!people.length) return null;
  return <ul className="divide-y divide-line/70 overflow-hidden rounded-box bg-base-100 shadow-card">{people.map((contact) => (
    <li key={contact.id} className="flex items-center gap-3 px-3 py-2"><Avatar {...contact} size={30} />
      <button type="button" className="min-w-0 flex-1 rounded-field py-1 text-left" onClick={() => onOpen(contact)}><span className="block truncate font-medium">{contact.name}</span><span className="block truncate text-xs text-muted">{[contact.title, contact.phone].filter(Boolean).join(" · ")}</span></button>
      {contact.phone && <a className="btn btn-ghost btn-square btn-sm max-md:btn-md" href={tel(contact.phone)} aria-label={`${s.call}: ${contact.name}`}><Icon of={Phone} /></a>}
      {contact.email && <a className="btn btn-ghost btn-square btn-sm max-md:btn-md" href={`mailto:${contact.email}`} aria-label={`${s.email}: ${contact.name}`}><Icon of={Mail} /></a>}</li>))}</ul>;
}

type Values = Pick<Organization, "name" | "kind" | "phone" | "email" | "address" | "notes">;
function OrganizationForm({ item, submit, onSave }: { item?: Organization; submit: string; onSave: (value: Values) => Promise<unknown> }) {
  const s = useS();
  const [value, setValue] = useState<Values>({ name: item?.name ?? "", kind: item?.kind ?? "municipality", phone: item?.phone ?? "", email: item?.email ?? "", address: item?.address ?? "", notes: item?.notes ?? "" });
  const [start] = useState(value);
  const set = (patch: Partial<Values>) => setValue((old) => ({ ...old, ...patch }));
  return (
    <form className="space-y-4 px-5 pb-5" onSubmit={(event) => { event.preventDefault(); void onSave(value); }}>
      <KeepOpen dirty={(Object.keys(value) as (keyof Values)[]).some((key) => key !== "kind" && value[key] !== start[key])} />
      <Field label={s.name}><input autoFocus={!item} required maxLength={120} className="input w-full" value={value.name} onChange={(event) => set({ name: event.target.value })} /></Field>
      <Field label={s.type}><Select className="w-full" value={value.kind} onChange={(event) => set({ kind: event.target.value as Values["kind"] })}>{Object.entries(s.orgKind).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</Select></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field label={s.phone}><input type="tel" maxLength={40} className="input w-full" value={value.phone ?? ""} onChange={(event) => set({ phone: event.target.value })} /></Field><Field label={s.email}><input type="email" maxLength={200} className="input w-full" value={value.email ?? ""} onChange={(event) => set({ email: event.target.value })} /></Field></div>
      <Field label={s.address}><textarea rows={2} maxLength={500} className="textarea w-full" value={value.address ?? ""} onChange={(event) => set({ address: event.target.value })} /></Field>
      <Field label={s.notes}><textarea rows={2} maxLength={5000} className="textarea w-full" value={value.notes ?? ""} onChange={(event) => set({ notes: event.target.value })} /></Field>
      <div className="flex justify-end"><button className="btn btn-primary">{submit}</button></div>
    </form>
  );
}

function Detail({ item }: { item: Organization }) {
  const s = useS();
  const { ws } = useWs();
  const send = useSend();
  const path = usePath();
  const [, navigate] = useLocation();
  const { newCard } = useShell();
  const [dialog, setDialog] = useState<"edit" | "delete" | Contact | "contact" | null>(null);
  const { data } = useCards({ org: [item.id], status: "open", sort: "due", limit: 100 });
  const contacts = ws.contacts.filter((contact) => contact.organizationId === item.id);
  return (
    <div className="min-w-0 space-y-7">
      <section>
        <header className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="text-xl font-semibold max-md:sr-only">{item.name}</h2><p className="text-sm text-muted">{s.orgKind[item.kind]}</p></div>
          <span className="flex flex-wrap gap-2">
            {item.phone && <a className="btn btn-sm max-md:btn-md" href={tel(item.phone)}><Icon of={Phone} size={16} />{item.phone}</a>}
            {item.email && <a className="btn btn-sm max-md:btn-md" href={`mailto:${item.email}`}><Icon of={Mail} size={16} />{s.email}</a>}
            {(item.address || item.lat != null) && <a className="btn btn-sm max-md:btn-md" href={mapsLink(item)} target="_blank" rel="noreferrer"><Icon of={MapPin} size={16} />{s.directions}</a>}
            <button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => setDialog("edit")}>{s.edit}</button><IconButton of={Trash2} label={s.delete} onClick={() => setDialog("delete")} />
          </span></header>
        {item.address && <p className="mt-2 max-w-prose text-sm">{item.address}</p>}
        {item.notes && <p className="mt-2 max-w-prose text-sm whitespace-pre-wrap text-muted">{item.notes}</p>}
      </section>
      <section>
        <header className="mb-2 flex items-center justify-between"><h3 className="font-semibold">{s.contacts}</h3><button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => setDialog("contact")}><Icon of={Plus} size={16} />{s.addContact}</button></header>
        <People people={contacts} onOpen={setDialog} />
      </section>
      <section><header className="mb-2 flex items-center justify-between"><h3 className="font-semibold">{s.openCards}</h3><button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => newCard({ organizationId: item.id })}><Icon of={Plus} size={16} />{s.addCard}</button></header>
        {!!data?.cards.length && <CardRows>{data.cards.map((card) => <CardRow key={card.id} card={card} />)}</CardRows>}</section>
      {dialog === "edit" && <Dialog label={s.edit} onClose={() => setDialog(null)}><DialogHead title={s.edit} onClose={() => setDialog(null)} /><OrganizationForm item={item} submit={s.save} onSave={async (value) => { if (await send("PATCH", `/organizations/${item.id}`, value)) { setDialog(null); toast({ text: s.saved }); } }} /></Dialog>}
      {dialog === "delete" && <Confirm title={`${s.delete}: ${item.name}`} text={s.deleteOrgAsk} action={s.delete} onClose={() => setDialog(null)} onYes={async () => { if (await send("DELETE", `/organizations/${item.id}`)) navigate(path("/organizations")); }} />}
      {dialog && typeof dialog === "object" || dialog === "contact" ? <ContactDialog organizationId={item.id} contact={typeof dialog === "object" ? dialog : undefined} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

function ContactDialog({ organizationId, contact, onClose }: { organizationId: string | null; contact?: Contact; onClose: () => void }) {
  const s = useS();
  const send = useSend();
  const [value, setValue] = useState({ name: contact?.name ?? "", title: contact?.title ?? "", phone: contact?.phone ?? "", email: contact?.email ?? "", organizationId: contact ? contact.organizationId : organizationId });
  const [start] = useState(value);
  const { ws } = useWs();
  const input = (key: "name" | "title" | "phone" | "email", type = "text") => <input type={type} required={key === "name"} autoFocus={key === "name"} maxLength={key === "phone" ? 40 : 120} className="input w-full" value={value[key]} onChange={(event) => setValue({ ...value, [key]: event.target.value })} />;
  return (
    <Dialog label={contact ? contact.name : s.newContact} onClose={onClose}><DialogHead title={contact ? contact.name : s.newContact} onClose={onClose} />
      <form className="space-y-4 px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); if (await send(contact ? "PATCH" : "POST", contact ? `/contacts/${contact.id}` : "/contacts", value)) onClose(); }}>
        <KeepOpen dirty={(["name", "title", "phone", "email"] as const).some((key) => value[key] !== start[key])} />
        <Field label={s.name}>{input("name")}</Field><Field label={s.organization}><Select className="w-full" value={value.organizationId ?? ""} onChange={(event) => setValue({ ...value, organizationId: event.target.value || null })}><option value="">{s.noOrganization}</option>{ws.organizations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field><Field label={s.role}>{input("title")}</Field><Field label={s.phone}>{input("phone", "tel")}</Field><Field label={s.email}>{input("email", "email")}</Field>
        <div className="flex justify-between">{contact ? <button type="button" className="btn btn-ghost -ml-3 text-error" onClick={async () => { if (await send("DELETE", `/contacts/${contact.id}`)) onClose(); }}>{s.delete}</button> : <span />}<button className="btn btn-primary">{s.save}</button></div>
      </form></Dialog>
  );
}
