// Lengths and large numbers, as every label writes them.

/** Mean year of the prototype's ruler (365.25 days). It sets tick spacing, never a calendar tick's place. */
export const YEAR_SECONDS = 31_557_600;

export const MILLION = 1e6;
const BILLION = 1e9;

export const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

const fourDecimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

/** "66 million", "13.8 billion". */
export function bigNumber(count: number): string {
  return count >= BILLION ? `${grouped.format(count / BILLION)} billion` : `${grouped.format(count / MILLION)} million`;
}

/** The finest step, in years, that bigNumber can write for a count this size. */
export const bigNumberStep = (count: number) => (count >= BILLION ? BILLION : MILLION) / 1000;

/**
 * How a tick says a count of years, from the best to the last resort. "plain" leaves out the words
 * around the number, which the caption says. "tight" writes millions in digits, which are narrower
 * than "100.012 million", and gives billions a fourth decimal. "ends" gives only the last six digits
 * of a number of billions.
 */
export const FORMS = ["full", "plain", "tight", "ends"] as const;
export type Form = (typeof FORMS)[number];

/** The number itself, the same way all along a ruler whose labels stand `step` years apart. */
export function yearsOnTick(count: number, step: number, form: Form): string {
  const digits = grouped.format(count);
  if (count < MILLION) return digits;
  const billions = count >= BILLION;
  const inWords = step >= bigNumberStep(count) || count % BILLION === 0;
  if (inWords && (billions || form === "full" || form === "plain")) return bigNumber(count);
  if (billions && form === "tight" && step >= BILLION / 10_000) return `${fourDecimals.format(count / BILLION)} billion`;
  // The same six digits come again a million years on. With labels this close, that is off the screen.
  if (billions && form === "ends" && step <= 200_000) return `…${digits.slice(-7)}`;
  return digits;
}
