/** Which news reaches someone, and how. Shared by the server, which keeps to it, and the pages where it is chosen. */
/** Seconds without a change after which what someone did to a card is told, until the administrator chooses another number. */
export const QUIET_SECONDS = 30;

export const KINDS = ["assigned", "mentioned", "commented", "moved", "updated", "reminder"] as const;
export type Kind = (typeof KINDS)[number];
export const CHANNELS = ["app", "push", "email"] as const;
export type Channel = (typeof CHANNELS)[number];

/** What speaks to a person directly also goes out by e-mail; ambient movement only when they ask for it. */
const MAILED = new Set<Kind>(["assigned", "mentioned", "reminder"]);
const MASTER: Partial<Record<Channel, string>> = { push: "pushNotifications", email: "emailNotifications" };

export const prefKey = (kind: Kind, channel: Channel) => `notify.${kind}.${channel}`;
export const chosen = (prefs: Record<string, unknown>, kind: Kind, channel: Channel) => { const value = prefs[prefKey(kind, channel)]; return typeof value === "boolean" ? value : channel !== "email" || MAILED.has(kind); };
/** The switch for the whole channel comes first. */
export const channelOn = (prefs: Record<string, unknown>, channel: Channel) => !MASTER[channel] || prefs[MASTER[channel]!] !== false;
export const wants = (prefs: Record<string, unknown>, kind: Kind, channel: Channel) => channelOn(prefs, channel) && chosen(prefs, kind, channel);
