import { afterAll, afterEach, expect, it, vi } from "vitest";
import { closeDb } from "../src/server/db";
import { defaultWorkspaceName } from "../src/server/services/workspaces";
import { board, call, join, person } from "./helpers";

afterAll(closeDb);
afterEach(() => { vi.unstubAllGlobals(); });

/** Stands in for a provider. Keeps what it was sent; answers each request with the next reply. */
function provider(...replies: [number, unknown][]) {
  const seen: { url: string; auth: string | null; body: any }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    seen.push({ url: String(input instanceof Request ? input.url : input), auth: headers.get("authorization") ?? headers.get("x-api-key"), body: init?.body ? JSON.parse(String(init.body)) : null });
    const [status, body] = replies.shift() ?? [500, {}];
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return seen;
}
const claude = (stop: string, content: unknown[]) => [200, { id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason: stop, stop_sequence: null, content, usage: { input_tokens: 1, output_tokens: 1 } }] as [number, unknown];
const chat = (message: object) => [200, { id: "c", object: "chat.completion", created: 0, model: "m", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: null, ...message } }] }] as [number, unknown];
async function office(provider: string, model: string) {
  const ayse = await person("Ayse"), { columns } = await board(ayse);
  const card = (await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Çınarköy ölçümü" })).data;
  expect((await ayse.at("PUT", "/ai", { provider, model, apiKey: "sk-test-0123456789abcdef" })).status).toBe(200);
  return { ayse, card };
}

it("answers through Claude after looking the jobs up", async () => {
  const { ayse } = await office("anthropic", "claude-opus-5-6");
  const seen = provider(claude("tool_use", [{ type: "tool_use", id: "t1", name: "search_cards", input: { query: "cinarkoy" } }]), claude("end_turn", [{ type: "text", text: "Ölçüm Plan sütununda." }]));
  const { status, data } = await ayse.at("POST", "/ai/ask", { turns: [{ role: "user", content: "Ölçüm ne durumda?" }] });
  expect([status, JSON.stringify(data)]).toEqual([200, expect.stringContaining("Ölçüm Plan sütununda.")]);
  expect(seen[0]).toMatchObject({ url: expect.stringContaining("https://api.anthropic.com/v1/messages"), auth: "Bearer sk-test-0123456789abcdef", body: { model: "claude-opus-5-6" } });
  expect(seen[0].body.tools.map((tool: { name: string }) => tool.name)).toContain("summary");
  // Reads only: a question can never change a card.
  expect(seen[0].body.tools.map((tool: { name: string }) => tool.name)).not.toContain("move_card");
  expect(JSON.stringify(seen[1].body.messages.at(-1))).toContain("Çınarköy ölçümü");
});

const reply = (output: unknown[]) => [200, { id: "r", object: "response", status: "completed", error: null, model: "m", output }] as [number, unknown];
const said = (text: string) => ({ type: "message", id: "m1", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] });

it("answers through OpenAI's Responses API, where tools and reasoning go together", async () => {
  const { ayse } = await office("openai", "gpt-x");
  const seen = provider(reply([{ type: "reasoning", id: "rs1", summary: [], encrypted_content: "sealed" }, { type: "function_call", id: "f1", call_id: "c1", name: "search_cards", arguments: "{\"text\":\"cinarkoy\"}", status: "completed" }]), reply([said("Plan sütununda.")]));
  const { status, data } = await ayse.at("POST", "/ai/ask", { turns: [{ role: "user", content: "Ne durumda?" }] });
  expect([status, JSON.stringify(data)]).toEqual([200, expect.stringContaining("Plan sütununda.")]);
  expect(seen[0]).toMatchObject({ url: "https://api.openai.com/v1/responses", auth: "Bearer sk-test-0123456789abcdef", body: { store: false, include: ["reasoning.encrypted_content"] } });
  expect(seen[1].body.input).toContainEqual(expect.objectContaining({ type: "reasoning", encrypted_content: "sealed" }));
  expect(seen[1].body.input.at(-1)).toMatchObject({ type: "function_call_output", call_id: "c1", output: expect.stringContaining("Çınarköy ölçümü") });
});

it("answers through a Chat Completions server", async () => {
  const host = "https://router.huggingface.co/v1";
  const { ayse } = await office("huggingface", "some/model");
  const seen = provider(chat({ tool_calls: [{ id: "t1", type: "function", function: { name: "search_cards", arguments: "{\"query\":\"cinarkoy\"}" } }] }), chat({ content: "Plan sütununda." }));
  const { status, data } = await ayse.at("POST", "/ai/ask", { turns: [{ role: "user", content: "Ne durumda?" }] });
  expect([status, JSON.stringify(data)]).toEqual([200, expect.stringContaining("Plan sütununda.")]);
  expect(seen[0]).toMatchObject({ url: `${host}/chat/completions`, auth: "Bearer sk-test-0123456789abcdef" });
  expect(seen[1].body.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "t1", content: expect.stringContaining("Çınarköy ölçümü") });
});

it("keeps what was asked with its answer, for the person who asked only", async () => {
  const { ayse } = await office("anthropic", "claude-opus-5-6");
  const talk = crypto.randomUUID();
  const seen = provider([400, { type: "error", error: { type: "invalid_request_error", message: "down" } }], claude("end_turn", [{ type: "text", text: "**Plan** sütununda." }]), claude("end_turn", [{ type: "text", text: "Yarın." }]));
  expect((await ayse.at("POST", "/ai/ask", { talk, question: "Ölçüm ne durumda?" })).status).toBe(502);
  expect((await ayse.at("GET", `/ai/talks/${talk}`)).data).toMatchObject({ title: "Ölçüm ne durumda?", waiting: false, failed: { code: "ai_failed" }, turns: [{ role: "user" }] });
  // Asked again, it is still one question.
  expect((await ayse.at("POST", "/ai/ask", { talk, question: "Ölçüm ne durumda?" })).data.answer).toBe("**Plan** sütununda.");
  await ayse.at("POST", "/ai/ask", { talk, question: "Ne zaman?" });
  expect(seen.at(-1)!.body.messages).toHaveLength(3);
  expect((await ayse.at("GET", `/ai/talks/${talk}`)).data).toMatchObject({ failed: null, turns: [{ role: "user" }, { content: "**Plan** sütununda." }, { content: "Ne zaman?" }, { content: "Yarın." }] });
  expect((await ayse.at("GET", "/ai/talks")).data.talks).toMatchObject([{ id: talk, title: "Ölçüm ne durumda?", glimpse: "Yarın." }]);
  const mert = await person("Mert");
  await join(ayse, mert);
  expect((await call(mert.token, "GET", `/w/${ayse.ws}/ai/talks`)).data.talks).toEqual([]);
  expect((await call(mert.token, "GET", `/w/${ayse.ws}/ai/talks/${talk}`)).status).toBe(404);
  expect((await call(mert.token, "POST", `/w/${ayse.ws}/ai/ask`, { talk, question: "?" })).status).toBe(404);
  expect((await ayse.at("DELETE", `/ai/talks/${talk}`)).status).toBe(200);
  expect((await ayse.at("GET", "/ai/talks")).data.talks).toEqual([]);
});

it("answers a mention under the same card", async () => {
  const { ayse, card } = await office("anthropic", "claude-opus-5-6");
  const seen = provider(claude("end_turn", [{ type: "text", text: "Henüz başlamadı." }]));
  await ayse.at("POST", `/cards/${card.id}/comments`, { body: "@[Panok](panok) bu iş başladı mı?" });
  await vi.waitFor(async () => expect((await ayse.at("GET", `/cards/${card.id}`)).data.comments.map((item: { body: string }) => item.body)).toContain("Henüz başlamadı."), { timeout: 4000 });
  expect(seen[0].body.system).toContain("Çınarköy ölçümü");
});

it("says so when the provider rejects the key, and never gives the key back", async () => {
  const { ayse } = await office("anthropic", "claude-opus-5-6");
  provider([401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }]);
  expect((await ayse.at("POST", "/ai/ask", { turns: [{ role: "user", content: "?" }] })).data.error.code).toBe("ai_key_rejected");
  expect(JSON.stringify((await ayse.at("GET", "/ai")).data)).not.toContain("0123456789");
});

it("names first workspaces after their owner and sorts by the Turkish alphabet", async () => {
  expect(["Ayşe Yılmaz", "Mert", "Oğuz", "Nur", "Gül", "Yönetici", "Ali"].map((name) => defaultWorkspaceName(name, "tr"))).toEqual(["Ayşe'nin alanı", "Mert'in alanı", "Oğuz'un alanı", "Nur'un alanı", "Gül'ün alanı", "Yönetici'nin alanı", "Ali'nin alanı"]);
  const ayse = await person("Ayse");
  for (const name of ["Yeşilova", "Çınarköy", "Deniz", "Ilıca", "İnegöl", "Hisar", "Cumalı"]) await ayse.at("POST", "/organizations", { name });
  expect((await call(ayse.token, "GET", `/w/${ayse.ws}`)).data.organizations.map((item: { name: string }) => item.name)).toEqual(["Cumalı", "Çınarköy", "Deniz", "Hisar", "Ilıca", "İnegöl", "Yeşilova"]);
});
