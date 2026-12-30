// React has no build that a browser can import, so make one for the tests. The package itself stays unbundled:
// the leak recorder recognises it by its /dist/ address.
import { build } from 'esbuild';
import { join } from 'node:path';

await build({
  stdin: {
    contents: `export { createElement, StrictMode, useEffect, useRef, useState, version } from 'react'; export { createRoot } from 'react-dom/client';`,
    resolveDir: import.meta.dirname,
  },
  bundle: true,
  format: 'esm',
  define: { 'process.env.NODE_ENV': '"development"' }, // strict mode mounts twice only in development
  outfile: join(import.meta.dirname, '.build/react.js'),
});
