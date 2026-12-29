/** Proof for phones that this site's card links may open in the app. Empty until the signing details are known. */
const list = (key: string) => (process.env[key] ?? "").split(",").map((item) => item.trim()).filter(Boolean);
const APP = "dev.yesil.panok";
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" } });

export const assetLinks = () => json(list("ANDROID_CERT_SHA256").length ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: APP, sha256_cert_fingerprints: list("ANDROID_CERT_SHA256") } }] : []);
export const appleLinks = () => json({ applinks: { details: list("APPLE_TEAM_ID").map((team) => ({ appIDs: [`${team}.${APP}`], components: [{ "/": "/ui/w/*" }] })) } });
