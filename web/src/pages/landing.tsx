import { AlignLeft, Check, Ellipsis, ListChecks, MapPin, Phone } from "lucide";
import type { CSSProperties } from "react";
import type { Locale } from "../lib/describe";
import { LANDING } from "../lib/landing";
import { PRIVACY } from "../lib/privacy";
import { env } from "../server/env";
import { Icon, Logo } from "../ui/parts/base";

/** The stores' own artwork, in the page's language. Apple asks to stand first. */
const STORES = [
  { store: "apple", href: "https://apps.apple.com/app/id6853433162", file: "app-store", type: "svg", sizes: { tr: [151, 40], en: [120, 40] } },
  { store: "google", href: "https://play.google.com/store/apps/details?id=dev.yesil.panok", file: "google-play", type: "png", sizes: { tr: [646, 192], en: [564, 168] } },
] as const;
const Stores = ({ lang }: { lang: Locale }) => (
  <div className="stores">{STORES.map(({ store, href, file, type, sizes }) => (
    <a key={store} href={href}><img src={`/badges/${file}-${lang}.${type}`} alt={LANDING[lang].stores[store]} width={sizes[lang][0]} height={sizes[lang][1]} /></a>
  ))}</div>
);

/** Browsers keep the films for a week: count up with every new cut. */
const CUT = "?v=2";
/** The product film and its upright short version, in public/film. Nothing but the pictures loads before play. */
const FILMS = [
  { file: "panok-film", words: "long", time: "2:54", width: 1920, height: 1080 },
  { file: "panok-reel", words: "short", time: "1:02", width: 720, height: 1280 },
] as const;

/** How far along its board a job is, as the app draws it: dashed, a third, two thirds, ticked, crossed out. */
const Disc = ({ at }: { at: number }) => (
  <svg className="disc" data-stage={at} viewBox="0 0 20 20" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx={10} cy={10} r={8} strokeDasharray={at === 0 ? "2.2 4.08" : undefined} fill={at === 3 ? "currentColor" : undefined} />
    {at === 3 ? <path className="tick" d="m6.5 10.3 2.4 2.3 4.6-4.9" /> : at === 4 ? <path d="m7.3 7.3 5.4 5.4m0-5.4-5.4 5.4" />
      : at > 0 && <circle cx={10} cy={10} r={2.5} strokeWidth={5} strokeLinecap="butt" pathLength={1} strokeDasharray={`${at / 3} 1`} transform="rotate(-90 10 10)" />}
  </svg>
);
/** Where the jobs of the two queues stand. */
const STAGES = { doing: [2, 2, 0], following: [2, 0, 1] };

export function Landing({ lang, known }: { lang: Locale; known: boolean }) {
  const w = LANDING[lang];
  const enter = known ? { href: "/ui/", text: w.boards } : { href: "/login", text: w.signIn };
  const sides = [{ name: w.sides.doing, rows: w.sides.doingRows, doing: true }, { name: w.sides.following, rows: w.sides.followingRows, doing: false }];
  return (
    <>
      <header className="top">
        <a href="/" className="logo"><Logo className="text-[1.7rem]" /></a>
        <nav>
          <a className="lang" href={`/?lang=${w.otherLang}`} hrefLang={w.otherLang} lang={w.otherLang} aria-label={w.other}><span className="full">{w.other}</span><span className="short">{w.otherLang.toUpperCase()}</span></a>
          <a href={enter.href} className="enter small">{enter.text}</a>
        </nav>
      </header>
      <main>
        <section className="story" data-story data-at="0" style={{ "--at": 0 } as CSSProperties}>
          <div className="stage">
            <div className="words">
              {w.steps.map((step, index) => (
                <div key={index} className="step" data-step={index}>
                  {index === 0 ? <h1>{step.title}</h1> : <h2>{step.title}</h2>}
                  <p>{step.text}</p>
                  {index === 0 && <div className="ways" data-enter><a href={enter.href} className="enter">{enter.text}</a><Stores lang={lang} /></div>}
                </div>
              ))}
            </div>
            <figure className="board">
              <figcaption>{w.sample}</figcaption>
              <div className="window"><div className="track">
                {w.columns.map((name, index) => (
                  <section key={index} className="column" data-column={index} aria-label={name}>
                    <h3>{index === 3 && <Icon of={Check} size={16} />}{name}</h3>
                    <div className="slot" />
                    {w.cards[index]!.map(([title, label, hue]) => (
                      <div key={title} className="card"><div>{label && <span className="label" data-hue={hue}>{label}</span>}<span className="row"><Disc at={index} /><span>{title}</span></span></div></div>
                    ))}
                  </section>
                ))}
                <article className="job">
                  <span className="row"><span className="stages">{w.steps.map((_, index) => <Disc key={index} at={index} />)}</span><span><strong>{w.job}</strong><span className="place">{w.place}</span></span></span>
                  <span className="facts"><Icon of={ListChecks} size={15} /><span data-done>{w.steps[0].done}</span><Icon of={AlignLeft} size={15} /><span className="who">MK</span></span>
                  <p className="last" aria-live="off">{w.steps.map((step, index) => <span key={index} data-line={index} data-done-text={step.done}>{step.state} · {step.when}</span>)}</p>
                </article>
              </div></div>
            </figure>
          </div>
        </section>

        <section className="film">
          <div className="lead"><h2>{w.film.title}</h2><p>{w.film.text}</p></div>
          <div className="reels">
            {FILMS.map(({ file, words, time, width, height }) => (
              <figure key={file}>
                <video data-film controls playsInline preload="none" poster={`/film/${file}.webp${CUT}`} width={width} height={height} aria-label={w.film[words]}><source src={`/film/${file}.mp4${CUT}`} type="video/mp4" /></video>
                <figcaption>{w.film[words]}, {time}</figcaption>
              </figure>
            ))}
          </div>
          <p className="note">{w.film.note}</p>
        </section>

        <section className="sides">
          <div className="lead"><h2>{w.sides.title}</h2><p>{w.sides.text}</p></div>
          <div className="pair">
            {sides.map((side) => (
              <div key={side.name} className="queue">
                <h3>{side.name}</h3>
                <ul>{side.rows.map(([group, title, detail], index) => (
                  <li key={title}>{(index === 0 || side.rows[index - 1]![0] !== group) && <p className={!side.doing && index === 0 ? "group late" : "group"}>{group}</p>}
                    <div className="line"><Disc at={STAGES[side.doing ? "doing" : "following"][index]!} /><span className="what"><strong>{title}</strong><span>{detail}</span></span>
                      <span className="acts">{side.doing && index < 2 && <><Icon of={Phone} size={18} /><Icon of={MapPin} size={18} /></>}<Icon of={Ellipsis} size={18} /></span></div></li>
                ))}</ul>
              </div>
            ))}
          </div>
        </section>

        <section className="past">
          <div className="lead"><h2>{w.past.title}</h2><p>{w.past.text}</p></div>
          <div className="pair">
            <div className="sheet">
              <h3>{w.past.events}</h3>
              {w.past.days.map(([day, events]) => (
                <div key={day}><h4>{day}</h4>
                  <ul>{events.map(([initials, who, job, did, where]) => <li key={did}><span className="face">{initials}</span><p>{who} <strong>{job}</strong> {did}<small>{where}</small></p></li>)}</ul></div>
              ))}
            </div>
            <div className="sheet">
              <h3>{w.past.summary}</h3><p className="range">{w.past.range}</p>
              <dl>{w.past.numbers.map(([value, name]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
              <h4>{w.past.finished}</h4>
              <ul className="jobs">{w.past.jobs.map(([job, when]) => <li key={job}><Disc at={3} /><p>{job}<small>{when}</small></p></li>)}</ul>
              <p className="range">{w.past.more}</p>
            </div>
          </div>
        </section>

        <section className="ask">
          <h2>{w.ask.title}</h2>
          <div className="talk">
            <p className="question">{w.ask.question}</p>
            <div className="answer"><img src="/mark.png" alt="Panok" width="64" height="64" loading="lazy" /><p>{w.ask.answer} <span className="cite">{w.ask.link}</span></p></div>
          </div>
          <ul className="ready">{w.ask.ready.map((question) => <li key={question}>{question}</li>)}</ul>
          <p className="note">{w.ask.text}</p>
        </section>

        <section className="end">
          <img src="/icon-512.png" alt="" width="512" height="512" loading="lazy" />
          <div><h2>{w.end.title}</h2><p>{w.end.text}</p><div className="ways"><a href={enter.href} className="enter">{enter.text}</a><Stores lang={lang} /></div></div>
        </section>
      </main>
      <footer><span>{new URL(env.appUrl).host}</span><a href="/privacy">{PRIVACY[lang].title}</a><small>{w.stores.marks}</small></footer>
    </>
  );
}
