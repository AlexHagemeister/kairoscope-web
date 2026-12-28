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
 * How a tick says a count of years. "plain" leaves out the words around the number, which the caption
 * says. "tight" is the last resort: all digits, which are narrower than "100.012 million", and only
 * the end of a number of billions.
 */
export type Form = "full" | "plain" | "tight";

/** The number itself, the same way all along a ruler whose labels stand `step` years apart. */
export function yearsOnTick(count: number, step: number, form: Form): string {
  const digits = grouped.format(count);
  if (count < MILLION) return digits;
  const inWords = step >= bigNumberStep(count) || count % BILLION === 0;
  if (inWords && (form !== "tight" || count >= BILLION)) return bigNumber(count);
  return form === "tight" && count >= BILLION ? `…${digits.slice(-7)}` : digits;
}
