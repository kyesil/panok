import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import app from "../src/server/app";
import { createSession } from "../src/server/services/auth";
import { person } from "./helpers";

async function open(path: string, headers: Record<string, string> = {}) {
  const response = await app.fetch(new Request(`http://localhost:4321${path}`, { headers }));
  return { status: response.status, headers: response.headers, text: await response.text() };
}

describe("pages", () => {
  it("speaks the visitor's language", async () => {
    expect((await open("/")).text).toContain("Her işin nerede kaldığı belli.");
    expect((await open("/", { "accept-language": "en-US,en;q=0.9" })).text).toContain("Know where every job stands.");
    expect((await open("/?lang=tr", { "accept-language": "en" })).text).toContain('<html lang="tr"');
  });

  it("remembers the language picked on the public page", async () => {
    const picked = (await open("/?lang=en")).headers.get("set-cookie")!;
    expect(picked).toContain("panok_lang=en");
    const cookie = picked.split(";")[0]!;
    for (const path of ["/", "/login", "/forgot"]) expect((await open(path, { cookie, "accept-language": "tr" })).text).toContain('<html lang="en"');
    expect((await open("/?lang=tr", { cookie })).text).toContain('<html lang="tr"');
    for (const path of ["/", "/?lang=xx"]) expect((await open(path)).headers.get("set-cookie")).toBeNull();
    expect((await open("/", { cookie: "panok_lang=xx" })).text).toContain('<html lang="tr"');
  });

  it("shows both films, with files that exist", async () => {
    const { text } = await open("/");
    const files = [...text.matchAll(/(?:src|poster)="(\/film\/[^"?]+)\?v=\d+"/g)].map((found) => found[1]!);
    expect(files).toEqual(["/film/panok-film.webp", "/film/panok-film.mp4", "/film/panok-reel.webp", "/film/panok-reel.mp4"]);
    for (const file of files) expect(existsSync(`public${file}`), file).toBe(true);
  });

  it("explains privacy in both languages, with the ways to delete an account", async () => {
    const { status, text } = await open("/privacy");
    expect(status).toBe(200);
    expect(text).toContain("Hesabı sil");
    expect(text).toContain('href="http://localhost:4321/privacy"');
    expect((await open("/privacy?lang=en")).text).toContain("Delete account");
    expect((await open("/")).text).toContain('href="/privacy"');
  });

  it("offers only the public page to search engines", async () => {
    expect((await open("/")).text).toContain('<link rel="canonical" href="http://localhost:4321/"/>');
    for (const path of ["/login", "/forgot", "/ui/", "/nothing-here"]) expect((await open(path)).text).toContain('content="noindex"');
  });

  it("serves the app for every address below /ui, with or without the last slash", async () => {
    for (const path of ["/ui", "/ui/", "/ui/w/one/b/two"]) {
      const { status, text } = await open(path);
      expect(status).toBe(200);
      expect(text).toContain('<div id="root"></div>');
      expect(text).toContain("src/client/app.tsx");
    }
    expect((await open("/login/")).status).toBe(200);
  });

  it("answers an unknown page and an unknown endpoint each in its own way", async () => {
    const page = await open("/nothing-here");
    expect(page.status).toBe(404);
    expect(page.text).toContain("Bu sayfa yok.");
    const endpoint = await open("/api/nothing-here");
    expect(endpoint.status).toBe(401);
    expect(endpoint.headers.get("content-type")).toContain("application/json");
  });

  it("draws an invitation without letting a name break out of the page", async () => {
    const ayse = await person("Ayşe");
    await ayse.at("PATCH", "", { name: "</script><script>alert(1)</script>" });
    const { data } = await ayse.at("POST", "/invites", { email: "mert@panok.test", role: "member" });
    const path = `/invite/${data.url.split("/").pop()}`;
    const { status, text, headers } = await open(path);
    expect(status).toBe(200);
    expect(headers.get("referrer-policy")).toBe("no-referrer");
    expect(text).toContain("mert@panok.test");
    expect(text).not.toContain("<script>alert");
    const { token } = await createSession(ayse.id, "web");
    expect((await open(path, { cookie: `panok_session=${token}` })).text).toContain(`"signedInAs":"${ayse.email}"`);
    expect((await open("/invite/unknown")).text).toContain('"invite":null');
  });
});
