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
 * How a tick says a count of years, the same way all along labels of one kind, which stand `step` years apart: in words
 * as far as three decimals go, then in digits. In the billions digits are too long for two to fit on a phone. There it
 * takes a fourth decimal, "4.5405 billion", and closer in gives only the last six digits, "…890,400", which come again
 * a million years on. That is off the screen.
 */
export function yearsOnTick(count: number, step: number): string {
  const digits = grouped.format(count);
  if (count < MILLION) return digits;
  if (step >= bigNumberStep(count) || count % BILLION === 0) return bigNumber(count);
  if (count < BILLION) return digits;
  return step >= BILLION / 10_000 ? `${fourDecimals.format(count / BILLION)} billion` : `…${digits.slice(-7)}`;
}
