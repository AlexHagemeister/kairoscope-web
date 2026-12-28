// Lengths and large numbers, as every label writes them.

/** Mean year of the prototype's ruler (365.25 days). It sets tick spacing, never a calendar tick's place. */
export const YEAR_SECONDS = 31_557_600;

export const MILLION = 1e6;
const BILLION = 1e9;

export const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

/** "66 million", "13.8 billion". */
export function bigNumber(count: number): string {
  return count >= BILLION ? `${grouped.format(count / BILLION)} billion` : `${grouped.format(count / MILLION)} million`;
}

/** The finest step, in years, that bigNumber can write for a count this size. */
export const bigNumberStep = (count: number) => (count >= BILLION ? BILLION : MILLION) / 1000;

/**
 * A count of years on a tick, on a ruler whose ticks stand `step` years apart. The caption says the
 * whole time, so after one decimal a tick gives only the end of a long number: "66 million", "66.1
 * million", then "…120,000" and "…250".
 */
export function shortYears(count: number, step: number): string {
  if (count < MILLION) return grouped.format(count);
  if (count % ((count >= BILLION ? BILLION : MILLION) / 10) === 0) return bigNumber(count);
  const digits = grouped.format(count);
  if (step >= MILLION) return `…${digits.slice(-11, -8)} million`;
  return `…${digits.slice(step < 1000 ? -3 : -7)}`;
}
