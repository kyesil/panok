import type { Locale } from "../lib/describe";
import { PRIVACY } from "../lib/privacy";
import { env } from "../server/env";
import { Logo } from "../ui/parts/base";

export function Privacy({ lang }: { lang: Locale }) {
  const w = PRIVACY[lang];
  const operator = env.operatorName || new URL(env.appUrl).host;
  return (
    <div className="mx-auto max-w-2xl px-5 pb-16">
      <header className="flex h-20 items-center justify-between">
        <a href="/"><Logo className="text-2xl" /></a>
        <a href={`/privacy?lang=${w.otherLang}`} hrefLang={w.otherLang} lang={w.otherLang} className="flex h-11 items-center px-2 font-medium underline-offset-4 hover:underline">{w.other}</a>
      </header>
      <main>
        <h1 className="mt-6 text-4xl font-semibold tracking-tight">{w.title}</h1>
        <p className="mt-2 text-sm text-muted">{w.updated}</p>
        <p className="mt-6 text-lg text-pretty">{w.intro(operator)}</p>
        {w.parts.map((part) => (
          <section key={part.id} id={part.id} className="mt-10 scroll-mt-6">
            <h2 className="text-xl font-semibold">{part.title}</h2>
            {part.text.map((text) => <p key={text} className="mt-3 leading-relaxed text-pretty">{text}</p>)}
          </section>
        ))}
        <section id="contact" className="mt-10 scroll-mt-6">
          <h2 className="text-xl font-semibold">{w.contact}</h2>
          <p className="mt-3 leading-relaxed">{w.ask(operator)}{env.operatorEmail && <>: <a className="font-medium text-primary underline underline-offset-4" href={`mailto:${env.operatorEmail}`}>{env.operatorEmail}</a></>}</p>
        </section>
      </main>
    </div>
  );
}
