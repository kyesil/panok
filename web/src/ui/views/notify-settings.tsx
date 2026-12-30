import { Fragment } from "react";
import { CHANNELS, channelOn, chosen, KINDS, prefKey, type Channel } from "../../lib/notify";
import { useMe, useS, useSetPrefs } from "../data";
import { Line, Part } from "./settings";

/** What someone wants to hear about, and how. */
export function NotifySettings() {
  const s = useS();
  const { user, server } = useMe();
  const setPrefs = useSetPrefs();
  const channels = CHANNELS.filter((channel) => channel === "app" || (channel === "push" ? server.push : server.mail));
  const names: Record<Channel, string> = { app: s.channelApp, push: s.channelPush, email: s.email };
  const whole = (key: string) => <input type="checkbox" className="toggle toggle-primary" checked={user.prefs[key] !== false} onChange={(event) => void setPrefs({ [key]: event.target.checked })} />;
  return (
    <>
      <Part title={s.notifySettings}>
        {channels.length > 1 && <div className="divide-y divide-line">
          {channels.includes("push") && <label className="block"><Line label={s.pushMe}>{whole("pushNotifications")}</Line></label>}
          {channels.includes("email") && <label className="block"><Line label={s.emailMe}>{whole("emailNotifications")}</Line></label>}
        </div>}
        <div role="table" aria-label={s.notifySettings} className="mt-4 grid items-center" style={{ gridTemplateColumns: `minmax(0,1fr) repeat(${channels.length}, minmax(4.25rem,auto))` }}>
          <div role="row" className="contents text-sm text-muted"><span role="columnheader" className="pb-2">{s.notifyWhen}</span>{channels.map((channel) => <span key={channel} role="columnheader" className="pb-2 text-center">{names[channel]}</span>)}</div>
          {KINDS.map((kind) => <div key={kind} role="row" className="contents">
            <span role="rowheader" className="flex min-h-12 items-center border-t border-line py-2 pr-3 leading-snug">{s.notifyKinds[kind]}</span>
            {channels.map((channel) => <Fragment key={channel}><label role="cell" className="flex h-full min-h-12 cursor-pointer items-center justify-center border-t border-line has-disabled:cursor-default">
              <input type="checkbox" className="checkbox checkbox-primary checkbox-sm" aria-label={`${s.notifyKinds[kind]}: ${names[channel]}`} disabled={!channelOn(user.prefs, channel)} checked={chosen(user.prefs, kind, channel) && channelOn(user.prefs, channel)}
                onChange={(event) => void setPrefs({ [prefKey(kind, channel)]: event.target.checked })} />
            </label></Fragment>)}
          </div>)}
        </div>
      </Part>
    </>
  );
}
