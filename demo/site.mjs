// Gathers the demo and the built package in _site, ready for GitHub Pages. Usage: npm run site
import { cp, rm } from 'node:fs/promises';

const at = (path) => new URL(`../${path}`, import.meta.url);
await rm(at('_site'), { recursive: true, force: true });
await cp(at('demo/index.html'), at('_site/index.html'));
await cp(at('demo/faq.html'), at('_site/faq.html'));
await cp(at('docs/scenes.jpg'), at('_site/scenes.jpg'));
await cp(at('dist'), at('_site/dist'), { recursive: true, filter: (path) => !path.endsWith('.d.ts') });
