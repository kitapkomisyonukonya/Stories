/**
 * Whether a recording still matches the text on screen. Only differences a listener could hear count.
 * These do not make a recording out of date:
 * - Arabic harakat, and tanwin written out as a letter in the narration input (شَيْئًا / شيئن);
 * - Qur'an marks, the ﴿ ﴾ brackets, punctuation, line and paragraph breaks, and words joined in the
 *   narration input so that a verse is read without stops;
 * - round brackets: what is in them is usually not read (sources, glosses), but an honorific in
 *   brackets sometimes is, so a recording matches when it fits either reading.
 */
const spoken = (text: string, brackets: 'drop' | 'read' = 'drop') =>
  (brackets === 'drop' ? text.replace(/\([^()]*\)/g, ' ') : text)
    // Shadda first, so that a doubled letter with tanwin (مَلِيًّا) reads like one without.
    .replace(/\u0651/g, '')
    // Tanwin read as a final n: the same on both sides, whether written with harakat or as a letter.
    .replace(/ةٌ|ةً|ةٍ/g, 'تن')
    .replace(/ًا|اً|ًى|ٌ|ٍ|ً/g, 'ن')
    // eslint-disable-next-line no-misleading-character-class -- harakat on their own, not combined letters
    .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED\u200B-\u200F\uFD3E\uFD3F]/gu, '')
    .replace(/\u0671/g, '\u0627')
    // A final ta marbuta is read as h at a pause: يونس إمرة / إمره.
    .replace(/\u0629/g, '\u0647')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .toLowerCase();

export const sameNarratedText = (recorded: string, shown: string): boolean =>
  spoken(recorded) === spoken(shown) || spoken(recorded, 'read') === spoken(shown, 'read');

/** Letters that differ between two short texts (edit distance). */
const distance = (a: string, b: string): number => {
  if (a.length * b.length > 4_000_000) return Math.max(a.length, b.length);
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = row;
  }
  return previous[b.length];
};

/** The part of two texts between their common beginning and end, word by word. */
const changedWords = (recorded: string, shown: string) => {
  const a = recorded.replace(/\s+/g, ' ').trim().split(' ');
  const b = shown.replace(/\s+/g, ' ').trim().split(' ');
  let start = 0;
  while (start < a.length && start < b.length && spoken(a[start]) === spoken(b[start])) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && spoken(a[a.length - 1 - end]) === spoken(b[b.length - 1 - end])) end += 1;
  const clip = (words: string[]) => {
    const text = words.join(' ');
    return text.length > 160 ? `${text.slice(0, 157)}…` : text;
  };
  return { recorded: clip(a.slice(start, a.length - end)), shown: clip(b.slice(start, b.length - end)) };
};

export interface NarrationDifference {
  /** "same": nothing a listener would hear; "minor": a letter or two (a spelling such as Marwa / Marwah); "changed": the words changed. */
  kind: 'same' | 'minor' | 'changed';
  /** The differing words, as recorded and as now on screen. */
  recorded: string;
  shown: string;
  /** How many letters differ. */
  letters?: number;
}

const lettersApart = (a: string, b: string) => {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return distance(a.slice(start, a.length - end), b.slice(start, b.length - end));
};

export const narrationDifference = (recorded: string, shown: string): NarrationDifference => {
  if (sameNarratedText(recorded, shown)) return { kind: 'same', recorded: '', shown: '' };
  const letters = Math.min(lettersApart(spoken(recorded), spoken(shown)), lettersApart(spoken(recorded, 'read'), spoken(shown, 'read')));
  return { kind: letters <= 2 ? 'minor' : 'changed', letters, ...changedWords(recorded, shown) };
};

/**
 * The text sent for narration, made from the text on screen by the project's reading rules: a
 * Qur'an verse (between ﴿ and ﴾) is read joined (wasl), without stops inside it. Round brackets
 * stay: the narration server leaves out what is in them.
 */
export const narrationInput = (shown: string): string =>
  shown
    .replace(/﴿([^﴾]*)﴾/g, (_, verse: string) => `﴿${verse.replace(/[.,،؛:!?؟]+(?=\s|$)/g, '')}﴾`)
    .replace(/[ \t]+([.,،؛:!?؟])/g, '$1');
