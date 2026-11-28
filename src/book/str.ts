/**
 * A stored string as trimmed text: undefined and null (an old row, a column
 * the query left out, a stand-in object) read as empty instead of throwing.
 * Every wording and size helper in the book code goes through this.
 */
export function cleanText(v: string | null | undefined): string {
  return typeof v === 'string' ? v.trim() : ''
}
