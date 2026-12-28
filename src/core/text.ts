// What a person typed, before it is stored.

/** Has at least one letter, number, mark of punctuation, or symbol. An emoji counts. */
export const isVisibleText = (text: string) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(text);

/** Holds nothing Postgres refuses: a null character, or half an emoji. */
export const isStorableText = (text: string) => !text.includes("\0") && text.isWellFormed();
