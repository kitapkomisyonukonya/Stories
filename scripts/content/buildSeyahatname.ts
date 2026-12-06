// Seyahatname (the travel journal): the place on each chapter stamp and the chapters of each map place,
// made from the books' journey maps. Runs before every build, so a map edited in the panel updates
// the stamps with it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEditionIndex } from '../../src/lib/seyahatname/places';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const catalog = JSON.parse(readFileSync(`${root}/src/content/bookCatalog.json`, 'utf8')) as {
  editions: { storyId: string; level: string }[];
};

const stories = JSON.parse(readFileSync(`${root}/src/content/stories.json`, 'utf8')) as {
  stories: { id: string; collection?: string; englishOnly?: boolean; arabicHidden?: boolean; arabicShownLevels?: string[]; englishOnlyLevels?: string[]; hidden?: boolean; availableLevels?: string[]; text: { en: { name: string } } }[];
};
// A book whose Arabic is hidden (arabicHidden) is English only on the shelf, so it counts as English only here too.
const englishOnly = new Set(stories.stories.filter(story => story.englishOnly || story.arabicHidden).map(story => story.id));
// Single levels without Arabic yet (e.g. a new A1 edition): "storyId:level".
const englishOnlyEditions = new Set(stories.stories.flatMap(story => (story.englishOnlyLevels ?? []).map(level => `${story.id}:${level}`)));
// Levels of an arabicHidden book whose Arabic is shown anyway: "storyId:level".
const arabicShownEditions = new Set(stories.stories.flatMap(story => (story.arabicShownLevels ?? []).map(level => `${story.id}:${level}`)));
const isEnglishOnly = (storyId: string, level: string) =>
  (englishOnly.has(storyId) && !arabicShownEditions.has(`${storyId}:${level}`)) || englishOnlyEditions.has(`${storyId}:${level}`);
// Books set before Islam (the prophets, Mecca before Islam) get no minaret on their stamps.
const beforeIslam = new Set(stories.stories.filter(story => story.collection === 'prophets' || story.id === 'mecca').map(story => story.id));

const readBook = (storyId: string, level: string, language: 'en' | 'ar') => {
  const file = `${root}/src/content/books/${storyId}-${level.toLowerCase()}-${language}.json`;
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).book : null;
};

const editions: Record<string, ReturnType<typeof buildEditionIndex>> = {};
for (const { storyId, level } of catalog.editions) {
  const en = readBook(storyId, level, 'en');
  if (!en) {
    // An Arabic-only edition (Pre-A1): its stamps come from the Arabic book, and it has no English side.
    const ar = readBook(storyId, level, 'ar');
    if (!ar) continue;
    const index = buildEditionIndex(ar, ar, { beforeIslam: beforeIslam.has(storyId) });
    editions[`${storyId}:${level}`] = { ...index, quick: { en: [], ar: index.quick.ar } };
    continue;
  }
  editions[`${storyId}:${level}`] = buildEditionIndex(en, isEnglishOnly(storyId, level) ? null : readBook(storyId, level, 'ar'), {
    beforeIslam: beforeIslam.has(storyId),
  });
}

const writeIfChanged = (file: string, text: string) => {
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (current !== text) writeFileSync(file, text);
  return current !== text;
};

const changed = writeIfChanged(`${root}/src/content/seyahatname.json`, `${JSON.stringify({ schema: 1, editions })}\n`);

// Open Badges 3.0 achievements (deploy/openBadges.mjs): a seal for every listed book, a certificate per level and language.
const RECORD_NOTE = 'Recorded by the Lisandan Kültüre app on the learner’s own device; the platform keeps no learner records.';
const nameOf = (storyId: string) => stories.stories.find(story => story.id === storyId)?.text.en.name ?? storyId;
// Hidden books, and levels of a shown book that are not on the shelf yet, get no badge.
const listed = catalog.editions.filter(({ storyId, level }) => {
  const story = stories.stories.find(item => item.id === storyId);
  return story && !story.hidden && (story.availableLevels ?? []).includes(level);
});
const achievements: Record<string, { type: string; name: string; description: string; criteria: string; level: string }> = {};
for (const { storyId, level } of listed) {
  achievements[`book-${storyId}-${level}`] = {
    type: 'Badge',
    name: `Book seal: ${nameOf(storyId)} · ${level}`,
    description: `Finished the book ${nameOf(storyId)} (${level}) of the Lisandan Kültüre digital library, up to its Final Challenge.`,
    criteria: `Finish the Final Challenge of ${nameOf(storyId)} (${level}) in the Lisandan Kültüre app. ${RECORD_NOTE}`,
    level,
  };
}
// One certificate per level and language: English for the books read in English, Arabic for those
// read in Arabic (books in English only are not asked for). One certificate never mixes the two.
const LANGUAGES = { en: 'English', ar: 'Arabic' } as const;
for (const level of ['A2', 'B1', 'B2']) {
  for (const [lang, language] of Object.entries(LANGUAGES)) {
    const books = listed
      .filter(edition => edition.level === level && (lang === 'en' || !isEnglishOnly(edition.storyId, edition.level)))
      .map(edition => nameOf(edition.storyId));
    if (!books.length) continue;
    achievements[`level-${level}-${lang}`] = {
      type: 'Certificate',
      name: `Level Certificate · ${level} · ${language}`,
      description: `Completed the ${level} journey of the Lisandan Kültüre digital library in ${language}: every ${level} book read in ${language} and sealed (${books.join(', ')}).`,
      criteria: `Finish the Final Challenge of every ${level} book in ${language} in the Lisandan Kültüre app. ${RECORD_NOTE}`,
      level,
    };
  }
}
mkdirSync(`${root}/public/ob`, { recursive: true });
writeIfChanged(`${root}/public/ob/achievements.json`, `${JSON.stringify({ schema: 1, achievements }, null, 1)}\n`);
console.log(`Seyahatname: ${Object.keys(editions).length} books, ${Object.keys(achievements).length} Open Badges achievements${changed ? ', index written' : ''}.`);
