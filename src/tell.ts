const NAME = 'seasonal-atmosphere: ';

/** Something is wrong, and whoever builds the site should mend it. */
export const warn = (text: string) => console.warn(NAME + text);

/** Nothing is wrong, but it may look that way while you build. Visitors of the finished site do not get to see it. */
export function hint(text: string) {
  if (/^$|(^|\.)localhost$|\.local$|^127\.|^10\.|^192\.168\.|^\[::1\]$/.test(location.hostname)) console.info(`${NAME}${text} (You only see this on your own computer.)`);
}
