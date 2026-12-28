import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

import { Themes } from '@/constants/theme';
import { APPEARANCE_KEY } from '@/lib/appearance-preference';

// Static pages are light. In the dark design they stay hidden until the app has applied it, except for the
// launch picture, which is always light. A system change meanwhile or an app that never starts must not keep the page hidden.
const DARK_START_STYLE = `html[data-dark-start], html[data-dark-start] body { background-color: ${Themes.dark.buddy.gradient[0]}; }
html[data-dark-start] body { visibility: hidden; }
html[data-dark-start] [data-testid="launch-screen"] { visibility: visible; }`;
const DARK_START_SCRIPT = `(function () {
  var page = document.documentElement, choice = null, system = matchMedia('(prefers-color-scheme: dark)');
  try { choice = localStorage.getItem('${APPEARANCE_KEY}'); } catch (error) {}
  if (choice === 'light' || (choice !== 'dark' && !system.matches)) return;
  page.dataset.darkStart = '';
  function show() { delete page.dataset.darkStart; }
  if (choice !== 'dark') system.addEventListener('change', show, { once: true });
  setTimeout(show, 5000);
})();`;

export default function Html({ children }: PropsWithChildren) {
  const { bodyAttributes, bodyNodes, headNodes, htmlAttributes } = useServerDocumentContext();

  return (
    <html {...htmlAttributes} lang="de" suppressHydrationWarning>
      <head>
        <title>Harzer Wander Buddy</title>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <ScrollViewStyleReset />
        {/* Matches the first gradient stop so overscroll and loading never flash white. */}
        <style dangerouslySetInnerHTML={{ __html: 'html, body { background-color: #F7F5EF; }' }} />
        <style dangerouslySetInnerHTML={{ __html: DARK_START_STYLE }} />
        <script dangerouslySetInnerHTML={{ __html: DARK_START_SCRIPT }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
