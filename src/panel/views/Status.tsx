import { useEffect, useMemo, useState } from 'react';
import { IconDown, IconEye, IconEyeOff, IconRefresh } from '../icons';
import { chapterFiles, forgetChapterFiles, prefetchChapterFiles, type ChapterFile, type MediaKind } from '../media';
import { useStore, type EditionSummary, type StoryEntry } from '../store';
import { levelsOf, shelfOf, SHELF_TEXT, type Shelf } from '../visibility';

/**
 * The state of every book, level and language on one page: what is written, what has pictures and
 * recordings, and who can see it. The live version of the "durum" report.
 */

type Media = Record<MediaKind, Record<number, ChapterFile>>;

interface Row {
  story: StoryEntry;
  level: string;
  en?: EditionSummary;
  ar?: EditionSummary;
  shelf: { en: Shelf; ar: Shelf };
}

const storyPages = (edition?: EditionSummary) => edition?.pages.filter(page => page.type === 'story') ?? [];

/** Chapters with a picture: the file the app finds in Storage, or a picture written into the chapter. */
const pictures = (row: Row, media?: Media) => {
  const pages = storyPages(row.en);
  return pages.filter(page => media?.image[page.id] || page.image).length;
};

const recordings = (edition: EditionSummary | undefined, files?: Record<number, ChapterFile>) => {
  const pages = storyPages(edition);
  return {
    have: pages.filter(page => files?.[page.id] || page.audio !== 'none').length,
    stale: pages.filter(page => page.audio === 'stale').length,
    minor: pages.filter(page => page.audio === 'minor').length,
  };
};

const exercisesDone = (edition?: EditionSummary) => storyPages(edition).filter(page => page.quick > 0).length;

type Tone = 'good' | 'warn' | 'bad' | 'none';
const tone = (have: number, of: number): Tone => (of === 0 ? 'none' : have >= of ? 'good' : have === 0 ? 'bad' : 'warn');

const Count = ({ have, of, note, loading, alert }: { have: number; of: number; note?: string; loading?: boolean; alert?: boolean }) => {
  if (!of) return <span className="st none">–</span>;
  if (loading) return <span className="st none">…</span>;
  const found = tone(have, of);
  const kind = alert && found === 'good' ? 'warn' : found;
  return (
    <span className={`st ${kind}`} title={note}>
      {found === 'good' ? '✓' : `${have}/${of}`}
      {note && <i>{note}</i>}
    </span>
  );
};

const ShelfChip = ({ shelf, language }: { shelf: Shelf; language: 'EN' | 'AR' }) => (
  <span className={`shelf is-${shelf.state}`} title={shelf.why}>
    {shelf.state === 'shelf' ? <IconEye size={12} /> : shelf.state === 'hidden' ? <IconEyeOff size={12} /> : null}
    {language} {SHELF_TEXT[shelf.state].toLowerCase()}
  </span>
);

type Filter = 'all' | 'shelf' | 'hidden' | 'gaps';

export const Status = () => {
  const summary = useStore(state => state.summary);
  const stories = useStore(state => state.stories);
  const [media, setMedia] = useState<Record<string, Media>>({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [round, setRound] = useState(0);

  const rows = useMemo<Row[]>(() => {
    if (!summary || !stories) return [];
    return stories.flatMap(story =>
      levelsOf(story, summary).map(level => {
        const en = summary.find(item => item.storyId === story.id && item.level === level && item.language === 'en');
        const ar = summary.find(item => item.storyId === story.id && item.level === level && item.language === 'ar');
        return { story, level, en, ar, shelf: { en: shelfOf(story, level, 'en', Boolean(en)), ar: shelfOf(story, level, 'ar', Boolean(ar)) } };
      }),
    );
  }, [summary, stories]);

  // Pictures and recordings live in Storage: every folder is listed in a few requests, then read per level.
  useEffect(() => {
    if (!rows.length) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    const pairs = rows.map(row => ({ storyId: row.story.id, level: row.level }));
    void prefetchChapterFiles(pairs).then(async () => {
      const found: Record<string, Media> = {};
      let errors = 0;
      await Promise.all(
        pairs.map(async pair => {
          const [image, englishAudio, arabicAudio] = await Promise.all(
            (['image', 'englishAudio', 'arabicAudio'] as MediaKind[]).map(kind =>
              chapterFiles(pair.storyId, pair.level, kind).catch(() => {
                errors += 1;
                return {};
              }),
            ),
          );
          found[`${pair.storyId}|${pair.level}`] = { image, englishAudio, arabicAudio };
        }),
      );
      if (!live) return;
      setMedia(found);
      setFailed(errors > 0 && Object.values(found).every(item => !Object.keys(item.image).length && !Object.keys(item.englishAudio).length));
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [rows, round]);

  const measured = rows.map(row => {
    const files = media[`${row.story.id}|${row.level}`];
    const chapters = storyPages(row.en).length || storyPages(row.ar).length;
    const enAudio = recordings(row.en, files?.englishAudio);
    const arAudio = recordings(row.ar, files?.arabicAudio);
    const guides = (row.en?.guides ? Number(row.en.guides.teacher) + Number(row.en.guides.selfStudy) : 0) + (row.ar?.guides ? Number(row.ar.guides.teacher) + Number(row.ar.guides.selfStudy) : 0);
    const guideOf = (row.en ? 2 : 0) + (row.ar ? 2 : 0);
    const pics = pictures(row, files);
    const exercises = exercisesDone(row.en) + exercisesDone(row.ar);
    const exerciseOf = storyPages(row.en).length + storyPages(row.ar).length;
    const gaps =
      !row.ar ||
      pics < chapters ||
      enAudio.have < storyPages(row.en).length ||
      (row.ar && arAudio.have < storyPages(row.ar).length) ||
      guides < guideOf ||
      exercises < exerciseOf ||
      enAudio.stale + arAudio.stale > 0;
    return { row, chapters, enAudio, arAudio, guides, guideOf, pics, exercises, exerciseOf, gaps };
  });

  const words = query.trim().toLocaleLowerCase('tr');
  const shown = measured.filter(item => {
    if (words && !`${item.row.story.text.en?.name} ${item.row.story.id} ${item.row.level}`.toLocaleLowerCase('tr').includes(words)) return false;
    if (filter === 'shelf') return item.row.shelf.en.state === 'shelf';
    if (filter === 'hidden') return item.row.shelf.en.state !== 'shelf' || item.row.shelf.ar.state !== 'shelf';
    if (filter === 'gaps') return !loading && item.gaps;
    return true;
  });

  const totals = {
    books: stories?.length ?? 0,
    onShelf: stories?.filter(story => !story.hidden).length ?? 0,
    editions: summary?.length ?? 0,
    chapters: (summary ?? []).reduce((sum, item) => sum + storyPages(item).length, 0),
    shelfEditions: measured.reduce((sum, item) => sum + Number(item.row.shelf.en.state === 'shelf') + Number(item.row.shelf.ar.state === 'shelf'), 0),
  };

  const csv = () => {
    const head = ['Kitap', 'Seviye', 'EN', 'AR', 'Bölüm', 'Alıştırmalı bölüm', 'Rehberler', 'Resim', 'EN ses', 'AR ses', 'Eski ses'];
    const lines = shown.map(item => [
      item.row.story.text.en?.name ?? item.row.story.id,
      item.row.level,
      SHELF_TEXT[item.row.shelf.en.state],
      SHELF_TEXT[item.row.shelf.ar.state],
      item.chapters,
      `${item.exercises}/${item.exerciseOf}`,
      `${item.guides}/${item.guideOf}`,
      `${item.pics}/${item.chapters}`,
      `${item.enAudio.have}/${storyPages(item.row.en).length}`,
      `${item.arAudio.have}/${storyPages(item.row.ar).length}`,
      item.enAudio.stale + item.arAudio.stale,
    ]);
    const text = [head, ...lines].map(line => line.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`\ufeff${text}`], { type: 'text/csv;charset=utf-8' }));
    link.download = `durum-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  let lastStory = '';
  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Durum</h1>
          <p>
            Her kitabın her seviyesi tek tabloda: ne yazıldı, resmi ve sesi tamam mı, rafta mı. Bir satıra tıklayınca kitabın sayfası açılır.
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              forgetChapterFiles();
              setRound(value => value + 1);
            }}
          >
            <IconRefresh size={16} /> Yenile
          </button>
          <button type="button" className="btn" onClick={csv} disabled={!shown.length}>
            <IconDown size={16} /> CSV indir
          </button>
        </div>
      </div>

      <div className="kpis">
        <div>
          <b>{totals.onShelf}</b>/{totals.books} <span>kitap rafta</span>
        </div>
        <div>
          <b>{totals.shelfEditions}</b>/{totals.editions} <span>baskı rafta (seviye × dil)</span>
        </div>
        <div>
          <b>{totals.chapters.toLocaleString('tr-TR')}</b> <span>bölüm, iki dil</span>
        </div>
      </div>

      <div className="toolbar">
        <div className="segmented" role="tablist" aria-label="Süz">
          {(
            [
              ['all', 'Hepsi'],
              ['shelf', 'Rafta olanlar'],
              ['hidden', 'Gizli olanlar'],
              ['gaps', 'Eksiği olanlar'],
            ] as [Filter, string][]
          ).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key)}>
              {label}
            </button>
          ))}
        </div>
        <input className="input search-small" type="search" placeholder="Kitap ara…" value={query} onChange={event => setQuery(event.target.value)} />
        <span className="legend small muted">
          <span className="st good">✓</span> tamam <span className="st warn">3/8</span> eksik <span className="st bad">0/8</span> hiç yok
        </span>
      </div>

      {failed && <div className="notice warn">Resim ve ses klasörleri okunamadı; o sütunlar sadece kitap dosyasındaki bilgiyi gösteriyor.</div>}

      <div className="card flush">
        <div className="table-wrap">
          <table className="status-table">
            <thead>
              <tr>
                <th>Kitap</th>
                <th>Seviye</th>
                <th>Kimler görür</th>
                <th className="num">Bölüm</th>
                <th className="num">Alıştırma</th>
                <th className="num">Rehberler</th>
                <th className="num">Resim</th>
                <th className="num">EN ses</th>
                <th className="num">AR ses</th>
              </tr>
            </thead>
            <tbody>
              {!summary || !stories ? (
                <tr>
                  <td colSpan={9} className="muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : shown.length === 0 ? (
                <tr>
                  <td colSpan={9} className="muted">
                    {filter === 'gaps' && loading ? 'Resim ve ses klasörlerine bakılıyor…' : 'Bu süzgece uyan seviye yok.'}
                  </td>
                </tr>
              ) : (
                shown.map(item => {
                  const first = item.row.story.id !== lastStory;
                  lastStory = item.row.story.id;
                  const open = () => (window.location.hash = `#/kitap/${item.row.story.id}?seviye=${encodeURIComponent(item.row.level)}`);
                  const staleNote = (audio: { stale: number; minor: number }) =>
                    audio.stale ? `${audio.stale} eski` : audio.minor ? `${audio.minor} küçük fark` : undefined;
                  return (
                    <tr key={`${item.row.story.id}-${item.row.level}`} className={first ? 'first' : ''} onClick={open}>
                      <th>{first ? <a href={`#/kitap/${item.row.story.id}`}>{item.row.story.text.en?.name ?? item.row.story.id}</a> : null}</th>
                      <td>
                        <b>{item.row.level}</b>
                      </td>
                      <td>
                        <span className="shelves">
                          <ShelfChip shelf={item.row.shelf.en} language="EN" />
                          <ShelfChip shelf={item.row.shelf.ar} language="AR" />
                        </span>
                      </td>
                      <td className="num">{item.chapters}</td>
                      <td className="num">
                        <Count have={item.exercises} of={item.exerciseOf} />
                      </td>
                      <td className="num">
                        <Count have={item.guides} of={item.guideOf} />
                      </td>
                      <td className="num">
                        <Count have={item.pics} of={item.chapters} loading={loading} />
                      </td>
                      <td className="num">
                        <Count have={item.enAudio.have} of={storyPages(item.row.en).length} loading={loading} note={staleNote(item.enAudio)} alert={item.enAudio.stale > 0} />
                      </td>
                      <td className="num">
                        <Count have={item.arAudio.have} of={storyPages(item.row.ar).length} loading={loading} note={staleNote(item.arAudio)} alert={item.arAudio.stale > 0} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>
        Rehberler: Teacher&apos;s Guide ve Self-Study Guide, iki dil (4 dosya). Alıştırma: Quick Challenge&apos;ı olan bölüm. Ses ve resim, uygulamanın
        baktığı klasörlerden sayılır. PDF&apos;ler ayrı depoda durduğu için burada sayılmıyor.
      </p>
    </div>
  );
};
