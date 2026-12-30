const NAME = 'seasonal-atmosphere: ';

/** Something is wrong, and whoever builds the site should mend it. */
export const warn = (text: string) => console.warn(NAME + text);

/** Names every option that does not exist, since a misspelled one would do nothing. */
export function onlyKnown(options: object, known: readonly string[]) {
  for (const name of Object.keys(options)) if (!known.includes(name)) warn(`there is no option "${name}", so it is left out. There ${known.length > 1 ? 'are' : 'is'}: ${known.join(', ')}.`);
}

/** It may be meant that way, or a mistake that only shows on the finished site. */
export const note = (text: string) => console.info(NAME + text);

/** Nothing is wrong, but it may look that way while you build. Visitors of the finished site do not get to see it. */
export function hint(text: string) {
  if (/^$|(^|\.)localhost$|\.local$|^127\.|^10\.|^192\.168\.|^\[::1\]$/.test(location.hostname)) console.info(`${NAME}${text} (You only see this on your own computer.)`);
}
