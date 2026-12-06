import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * The HTML shell for the web build. Expo Router only applies this file when
 * `expo.web.output` is "static" or "server"; the default SPA mode ignores it.
 */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />
        <title>Yu</title>
        <meta name="description" content="Yu — your phone companion for your Yu OS computer." />
        <meta name="theme-color" content="#071c2c" />
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  );
}
