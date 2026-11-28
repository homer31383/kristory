import nspell from 'nspell'
// The English (US) Hunspell dictionary from the dictionary-en package, bundled
// into this chunk as text (vite.config.ts alias; the package's own entry reads
// the files with node:fs). Nothing comes from a CDN.
import aff from 'dictionary-en-files/index.aff?raw'
import dic from 'dictionary-en-files/index.dic?raw'
import type { Speller } from './proofread'

/**
 * The spelling dictionary for Proofread. Only the Proofread screen imports
 * this module, and only dynamically, so nspell and the word list load on
 * that screen alone.
 */
export function createSpeller(): Speller {
  const spell = nspell(aff, dic)
  return {
    correct: (word) => spell.correct(word),
    suggest: (word) => spell.suggest(word),
  }
}
