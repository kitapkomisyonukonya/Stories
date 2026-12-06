import type { EditionSummary, StoryEntry } from './store';

/**
 * Who sees a book's level in a language. The rules are the app's (src/core/content/storyCatalog.ts):
 * a hidden book, a level not in availableLevels, or Arabic switched off (for the book, or for one
 * level through englishOnlyLevels) keep it off the shelf. It then opens only with the preview or
 * reviewer link (?gizli=1, ?gizli=hoca).
 */

export const LEVEL_ORDER = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1'];

export const sortLevels = (levels: Iterable<string>) => {
  const set = new Set(levels);
  return [...LEVEL_ORDER.filter(level => set.has(level)), ...[...set].filter(level => !LEVEL_ORDER.includes(level)).sort()];
};

export type ShelfState = 'shelf' | 'hidden' | 'missing';

export interface Shelf {
  state: ShelfState;
  /** Why it is not on the shelf, in a few words. */
  why?: string;
}

export const shelfOf = (story: StoryEntry, level: string, language: 'en' | 'ar', exists: boolean): Shelf => {
  if (!exists) return { state: 'missing', why: language === 'ar' ? 'Arapçası yazılmadı' : 'yazılmadı' };
  if (story.hidden) return { state: 'hidden', why: 'kitap gizli' };
  if (!story.availableLevels.includes(level)) return { state: 'hidden', why: 'seviye rafta değil' };
  if (language === 'ar') {
    if (story.englishOnly) return { state: 'hidden', why: 'kitap sadece İngilizce' };
    if (story.arabicHidden && !story.arabicShownLevels?.includes(level)) return { state: 'hidden', why: 'kitabın Arapçası gizli' };
    if (story.englishOnlyLevels?.includes(level)) return { state: 'hidden', why: 'bu seviyenin Arapçası gizli' };
  }
  return { state: 'shelf' };
};

/** Every level a book has a file for, plus the ones on its shelf, in level order. */
export const levelsOf = (story: StoryEntry, summary: EditionSummary[]) =>
  sortLevels([...story.availableLevels, ...summary.filter(item => item.storyId === story.id).map(item => item.level)]);

export const SHELF_TEXT: Record<ShelfState, string> = { shelf: 'Rafta', hidden: 'Gizli', missing: 'Yok' };
