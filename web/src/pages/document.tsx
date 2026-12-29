import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Locale } from "../lib/describe";
import { THEME_SCRIPT } from "../lib/theme";
import { env } from "../server/env";
import { asset, preloads } from "./assets";

type Page = {
  title: string; lang: Locale; children?: ReactNode; className?: string;
  /** Style sheets besides the shared one, and the script that brings the page to life. */
  styles?: string[]; script?: string;
  /** Only the public page is for search engines. */
  index?: { path: string; description: string };
};

function Document({ title, lang, children, className, styles = [], script, index }: Page) {
  const canonical = index && new URL(index.path, env.appUrl).href;
  return (
    <html lang={lang} data-theme="panok">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
        <title>{title}</title>
        {index ? <>
          <meta name="description" content={index.description} />
          <link rel="canonical" href={canonical} />
          <meta property="og:type" content="website" /><meta property="og:title" content={title} /><meta property="og:description" content={index.description} />
          <meta property="og:url" content={canonical} /><meta property="og:image" content={new URL("/icon-512.png", env.appUrl).href} />
        </> : <meta name="robots" content="noindex" />}
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#f6f8f6" />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#101512" />
        <link rel="icon" href="/favicon.ico" sizes="32x32" /><link rel="icon" href="/favicon.png" type="image/png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" /><link rel="manifest" href="/manifest.webmanifest" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {["src/styles/base.css", ...styles].map((source) => <link key={source} rel="stylesheet" href={asset(source)} />)}
        {script && <>{preloads(script).map((href) => <link key={href} rel="modulepreload" href={href} />)}<script type="module" src={asset(script)} /></>}
      </head>
      <body className={className}>{children}</body>
    </html>
  );
}

export const page = (props: Page) => `<!doctype html>${renderToStaticMarkup(<Document {...props} />)}`;
