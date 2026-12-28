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
