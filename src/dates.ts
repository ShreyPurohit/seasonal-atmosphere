const DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * Whether a date falls between two days of the year, both included, on the visitor's own calendar.
 * A range may run over the new year. A missing end means the start or the end of the year.
 */
export function inSeason(from = '01-01', to = '12-31', now = new Date()) {
  if (!DAY.test(from) || !DAY.test(to)) {
    console.warn(`seasonal-atmosphere: "from" and "to" must look like "09-22" (month, then day). Got "${from}" and "${to}", so nothing is shown.`);
    return false;
  }
  const two = (n: number) => String(n).padStart(2, '0');
  const today = `${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return from <= to ? from <= today && today <= to : today >= from || today <= to;
}
