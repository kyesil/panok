import { and, eq, isNull, sql } from "drizzle-orm";
import { t } from "../db";
import { found } from "../errors";
import type { Ctx } from "./access";
import { already, mutate, type Mutation } from "./mutation";

type OrganizationInput = Partial<Pick<typeof t.organizations.$inferInsert, "name" | "kind" | "phone" | "email" | "address" | "lat" | "lng" | "notes">>;
type ContactInput = Partial<Pick<typeof t.contacts.$inferInsert, "name" | "title" | "phone" | "email" | "organizationId">>;

export const createLabel = (ctx: Ctx, input: { id?: string; name: string; color: string }) => mutate(ctx, async (m) => {
  if (await already(m.tx, t.labels, ctx.workspaceId, input.id)) return { id: input.id! };
  m.touch("workspace");
  return (await m.tx.insert(t.labels).values({ workspaceId: ctx.workspaceId, ...input }).returning({ id: t.labels.id }))[0];
});
export const updateLabel = (ctx: Ctx, id: string, input: { name?: string; color?: string }) => mutate(ctx, async (m) => {
  m.touch("workspace");
  found((await m.tx.update(t.labels).set(input).where(and(eq(t.labels.workspaceId, ctx.workspaceId), eq(t.labels.id, id))).returning({ id: t.labels.id }))[0]);
});
export const deleteLabel = (ctx: Ctx, id: string) => mutate(ctx, async (m) => {
  m.touch("workspace");
  await m.tx.delete(t.labels).where(and(eq(t.labels.workspaceId, ctx.workspaceId), eq(t.labels.id, id)));
});

const org = (ctx: Ctx, id: string) => and(eq(t.organizations.workspaceId, ctx.workspaceId), eq(t.organizations.id, id));
const person = (ctx: Ctx, id: string) => and(eq(t.contacts.workspaceId, ctx.workspaceId), eq(t.contacts.id, id));

export const createOrganization = (ctx: Ctx, input: OrganizationInput & { id?: string; name: string }) => mutate(ctx, async (m) => {
  if (await already(m.tx, t.organizations, ctx.workspaceId, input.id)) return { id: input.id! };
  m.touch("workspace");
  return (await m.tx.insert(t.organizations).values({ ...input, workspaceId: ctx.workspaceId }).returning({ id: t.organizations.id }))[0];
});
export const updateOrganization = (ctx: Ctx, id: string, input: OrganizationInput) => mutate(ctx, async (m) => {
  m.touch("workspace");
  found((await m.tx.update(t.organizations).set(input).where(org(ctx, id)).returning({ id: t.organizations.id }))[0]);
});
/** Cards keep everything else; they only lose the link. */
export const deleteOrganization = (ctx: Ctx, id: string) => mutate(ctx, async (m) => {
  m.touch("workspace");
  await m.tx.update(t.cards).set({ organizationId: null, contactId: null }).where(and(eq(t.cards.workspaceId, ctx.workspaceId), eq(t.cards.organizationId, id)));
  found((await m.tx.delete(t.organizations).where(org(ctx, id)).returning({ id: t.organizations.id }))[0]);
});

const known = async (m: Mutation, ctx: Ctx, organizationId?: string | null) => { if (organizationId) found((await m.tx.select({ id: t.organizations.id }).from(t.organizations).where(org(ctx, organizationId)))[0]); };

/** With or without an institution. */
export const createContact = (ctx: Ctx, input: ContactInput & { id?: string; name: string }) => mutate(ctx, async (m) => {
  if (await already(m.tx, t.contacts, ctx.workspaceId, input.id)) return { id: input.id! };
  await known(m, ctx, input.organizationId);
  m.touch("workspace");
  return (await m.tx.insert(t.contacts).values({ ...input, workspaceId: ctx.workspaceId }).returning({ id: t.contacts.id }))[0];
});
export const updateContact = (ctx: Ctx, id: string, input: ContactInput) => mutate(ctx, async (m) => {
  m.touch("workspace");
  if (input.organizationId !== undefined) {
    await known(m, ctx, input.organizationId);
    // Cards that named only the person now name the institution too. A job done for another institution stays with it.
    if (input.organizationId) for (const card of await m.tx.update(t.cards).set({ organizationId: input.organizationId, version: sql`${t.cards.version} + 1` })
      .where(and(eq(t.cards.workspaceId, ctx.workspaceId), eq(t.cards.contactId, id), isNull(t.cards.organizationId))).returning({ id: t.cards.id, boardId: t.cards.boardId })) m.touch("card", card.boardId, card.id);
  }
  found((await m.tx.update(t.contacts).set(input).where(person(ctx, id)).returning({ id: t.contacts.id }))[0]);
});
export const deleteContact = (ctx: Ctx, id: string) => mutate(ctx, async (m) => {
  m.touch("workspace");
  await m.tx.update(t.cards).set({ contactId: null }).where(and(eq(t.cards.workspaceId, ctx.workspaceId), eq(t.cards.contactId, id)));
  await m.tx.delete(t.contacts).where(person(ctx, id));
});
