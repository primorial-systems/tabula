/**
 * SHARED ENGLISH TEXT HELPERS — one implementation each.
 *
 * These were copy-pasted across operators, composition, grounded frames,
 * learned frames, relations, contradictions, polysemy probes, sense, and
 * elaboration; every copy had to change together or the app's voice
 * diverged between answer paths.
 */

/** True when the word starts with a vowel sound letter (a/e/i/o/u). */
function startsWithVowel(word: string): boolean {
  return /^[aeiou]/i.test(word);
}

/** The indefinite article for a noun: "a bird" / "an animal". */
export function article(word: string): string {
  return startsWithVowel(word) ? 'an' : 'a';
}

/** "a" / "a and b" / "a, b, and c" — the answer list phrasing. */
export function listPhrase(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  if (words.length === 2) return `${words[0]} and ${words[1]}`;
  return `${words.slice(0, -1).join(', ')}, and ${words[words.length - 1]}`;
}
