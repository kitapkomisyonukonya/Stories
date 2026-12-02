import { useEffect, useState } from 'react';
import { storyCover } from '../../core/content/storyCatalog';
import { TextField } from '../FieldEditor';
import { IconEye, IconEyeOff, IconSound } from '../icons';
import { PAGE_TYPES } from '../labels';
import { chapterFiles, thumb, type ChapterFile } from '../media';
import { navigate } from '../router';
import { isDirty, loadFile, mayEditPath, revertDraft, saveAll, updateDraft, useStore, type StoryEntry } from '../store';
import { confirm } from '../ui';
import { STORIES_PATH } from '../util';
import { levelsOf, shelfOf, sortLevels, SHELF_TEXT } from '../visibility';

const COLLECTIONS: Record<string, string> = { prophets: 'Peygamberler', history: 'Tarih', turkish: 'Türk-İslam büyükleri', today: 'Our World Today' };

export const Books = () => {
  const stories = useStore(state => state.stories);
  const summary = useStore(state => state.summary);
  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Kitaplar</h1>
          <p>Bir kitabı açın: seviyeleri, bölümleri, adı ve görünürlüğü orada. Bir bölüme tıklayınca uygulama açılır ve tıkladığınız her şeyi değiştirebilirsiniz.</p>
        </div>
      </div>
      {Object.entries(COLLECTIONS).map(([collection, title]) => {
        const list = (stories ?? []).filter(story => story.collection === collection);
        if (!list.length) return null;
        return (
          <section key={collection} style={{ marginBottom: 22 }}>
            <h2 className="section-title">{title}</h2>
            <div className="covers">
              {list.map(story => {
                const editions = (summary ?? []).filter(item => item.storyId === story.id);
                const chapters = editions.filter(item => item.language === 'en').reduce((sum, item) => sum + item.pages.filter(page => page.type === 'story').length, 0);
                return (
                  <button key={story.id} type="button" className="cover-card" onClick={() => navigate(`/kitap/${story.id}`)}>
                    <span className={`art${storyCover(story.id).placeholder ? ' placeholder' : ''}`} aria-hidden="true">
                      <img src={storyCover(story.id).imageSmall ?? storyCover(story.id).image} alt="" loading="lazy" />
                    </span>
                    <span className="body">
                      <b>{story.text.en?.name}</b>
                      <span dir="rtl" className="ar">
                        {story.text.ar?.name}
                      </span>
                      <span className="levels">
                        {levelsOf(story, summary ?? []).map(level => (
                          <span
                            key={level}
                            className={`level-pill${story.availableLevels.includes(level) && !story.hidden ? '' : ' off'}`}
                            title={story.availableLevels.includes(level) && !story.hidden ? 'Rafta' : 'Gizli'}
                          >
                            {level}
                          </span>
                        ))}
                        {story.hidden && <span className="chip warn">gizli</span>}
                        {!story.hidden && (story.arabicHidden || story.englishOnly) && <span className="chip">Arapçası gizli</span>}
                      </span>
                      <span className="small muted">{chapters} bölüm</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
};

export const BookDetail = ({ storyId, startLevel }: { storyId: string; startLevel?: string }) => {
  const summary = useStore(state => state.summary);
  const draft = useStore(state => state.drafts[STORIES_PATH]);
  const [level, setLevel] = useState<string | null>(startLevel ?? null);
  useEffect(() => {
    void loadFile(STORIES_PATH);
  }, []);
  const list = (draft?.value as { stories: StoryEntry[] } | undefined)?.stories;
  const index = list?.findIndex(item => item.id === storyId) ?? -1;
  const story = index >= 0 ? list![index] : undefined;
  if (!story) return <div className="content muted">{list ? 'Bu kitap bulunamadı.' : 'Yükleniyor…'}</div>;
  const editions = (summary ?? []).filter(item => item.storyId === storyId);
  const levels = levelsOf(story, summary ?? []);
  const chosen = level && levels.includes(level) ? level : (levels.find(item => story.availableLevels.includes(item)) ?? levels[0]);
  const edition = (lvl: string, language: 'en' | 'ar') => editions.find(item => item.level === lvl && item.language === language);
  const en = edition(chosen, 'en');
  const ar = edition(chosen, 'ar');
  const readOnly = !mayEditPath(STORIES_PATH);
  const changeStory = (change: (story: StoryEntry) => StoryEntry) =>
    updateDraft(STORIES_PATH, value => {
      const current = value as { stories: StoryEntry[] };
      return { ...current, stories: current.stories.map(item => (item.id === storyId ? change(item) : item)) };
    });
  const setText = (language: 'en' | 'ar', key: 'name' | 'description', text: string) =>
    changeStory(item => ({ ...item, text: { ...item.text, [language]: { ...item.text[language], [key]: text } } }));
  const without = <K extends keyof StoryEntry>(item: StoryEntry, key: K): StoryEntry => {
    const copy = { ...item };
    delete copy[key];
    return copy;
  };

  /** A level's English on or off the shelf. Pre-A1 and every other written level can be opened. */
  const setLevelShown = async (lvl: string, show: boolean) => {
    if (show) {
      const arabic = shelfOf({ ...story, availableLevels: [...story.availableLevels, lvl] }, lvl, 'ar', Boolean(edition(lvl, 'ar')));
      const text = story.hidden
        ? `${lvl} rafa eklenir ama kitabın kendisi gizli: kitap rafa çıkınca görünür.`
        : `Yayınlanınca ${lvl} seviyesini herkes görür${arabic.state === 'shelf' ? ', Arapçasıyla birlikte' : ' (Arapçası gizli kalır)'}. Metninin, alıştırmalarının ve sesinin bakıldığından emin olun.`;
      if (await confirm({ title: `${lvl} rafa çıksın mı?`, text, yes: 'Rafa çıkar' }))
        changeStory(item => ({ ...item, availableLevels: sortLevels([...item.availableLevels, lvl]) }));
    } else if (await confirm({ title: `${lvl} raftan kalksın mı?`, text: 'Yayınlanınca bu seviye raftan kalkar; sadece önizleme ve hoca bağlantısıyla açılır. Okurların ilerlemesi silinmez.', yes: 'Raftan kaldır', danger: true })) {
      changeStory(item => ({ ...item, availableLevels: item.availableLevels.filter(known => known !== lvl) }));
    }
  };

  /** A level's Arabic on or off, when the book's Arabic is on. */
  const setArabicLevelShown = (lvl: string, show: boolean) =>
    changeStory(item => {
      const next = show ? (item.englishOnlyLevels ?? []).filter(known => known !== lvl) : sortLevels([...(item.englishOnlyLevels ?? []), lvl]);
      return next.length ? { ...item, englishOnlyLevels: next } : without(item, 'englishOnlyLevels');
    });

  /** The book's Arabic as a whole. Levels without an Arabic file stay English only, so nobody meets an empty Arabic page. */
  const setArabicShown = async (show: boolean) => {
    if (show) {
      const noArabic = story.availableLevels.filter(lvl => !edition(lvl, 'ar'));
      const text = `Yayınlanınca rafta olan seviyelerin Arapçasını herkes görür.${noArabic.length ? ` Arapçası yazılmamış seviyeler (${noArabic.join(', ')}) sadece İngilizce kalır.` : ''} Hocaların bakıp onayladığından emin olun.`;
      if (await confirm({ title: 'Arapçası rafa çıksın mı?', text, yes: 'Arapçayı aç' }))
        changeStory(item => {
          const next = without(item, 'arabicHidden');
          const englishOnlyLevels = sortLevels([...(item.englishOnlyLevels ?? []), ...noArabic]);
          return englishOnlyLevels.length ? { ...next, englishOnlyLevels } : without(next, 'englishOnlyLevels');
        });
    } else if (await confirm({ title: 'Arapçası gizlensin mi?', text: 'Yayınlanınca bu kitabın bütün Arapça seviyeleri raftan kalkar; İngilizcesi kalır.', yes: 'Arapçayı gizle', danger: true })) {
      changeStory(item => ({ ...item, arabicHidden: true }));
    }
  };

  const setBookShown = async (show: boolean) => {
    if (show) {
      if (await confirm({ title: 'Kitap rafa çıksın mı?', text: `Yayınlanınca bu kitabı herkes görür: rafta işaretli seviyeleri (${story.availableLevels.join(', ') || 'hiçbiri'}) ve açık olan Arapçasıyla.`, yes: 'Rafa çıkar' }))
        changeStory(item => without(item, 'hidden'));
    } else if (await confirm({ title: 'Kitap gizlensin mi?', text: 'Yayınlanınca kitap raftan kalkar; sadece önizleme ve hoca bağlantısıyla açılır.', yes: 'Gizle', danger: true })) {
      changeStory(item => ({ ...item, hidden: true }));
    }
  };

  const arabicOff = Boolean(story.arabicHidden || story.englishOnly);

  return (
    <div className="content">
      <div className="page-head">
        <img className={`book-cover${storyCover(storyId).placeholder ? ' placeholder' : ''}`} src={storyCover(storyId).imageSmall ?? storyCover(storyId).image} alt="" />
        <div className="grow">
          <p className="small crumbs">
            <a href="#/kitaplar">Kitaplar</a> › {story.text.en?.name}
          </p>
          <h1>
            {story.text.en?.name}{' '}
            <span className={`chip ${story.hidden ? 'warn' : 'good'}`}>{story.hidden ? 'gizli' : 'rafta'}</span>
          </h1>
          <p dir="rtl" className="ar">
            {story.text.ar?.name}
          </p>
        </div>
      </div>

      <section className="card visibility" aria-label="Kimler görür">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h2>Kimler görür</h2>
            <p className="small muted">
              “Rafta” olan herkese görünür. “Gizli” olan sadece önizleme ve hoca bağlantısıyla (<code>?gizli=hoca</code>) açılır. Değişiklik yayınlanınca
              geçerli olur.
            </p>
          </div>
          {!readOnly && (
            <div className="row wrap">
              <button type="button" className="btn small" onClick={() => void setBookShown(Boolean(story.hidden))}>
                {story.hidden ? <IconEye size={15} /> : <IconEyeOff size={15} />} {story.hidden ? 'Kitabı rafa çıkar' : 'Kitabı gizle'}
              </button>
              {!story.englishOnly && (
                <button type="button" className="btn small" onClick={() => void setArabicShown(Boolean(story.arabicHidden))}>
                  {story.arabicHidden ? 'Arapçasını aç' : 'Arapçasını gizle'}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="table-wrap">
          <table className="shelf-table">
            <thead>
              <tr>
                <th>Seviye</th>
                <th>İngilizce</th>
                <th>Arapça</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {levels.map(lvl => {
                const enShelf = shelfOf(story, lvl, 'en', Boolean(edition(lvl, 'en')));
                const arShelf = shelfOf(story, lvl, 'ar', Boolean(edition(lvl, 'ar')));
                const levelOn = story.availableLevels.includes(lvl);
                const arLevelOn = !story.englishOnlyLevels?.includes(lvl);
                return (
                  <tr key={lvl} className={lvl === chosen ? 'chosen' : ''}>
                    <th>
                      <button type="button" className="linkish" onClick={() => setLevel(lvl)}>
                        {lvl}
                      </button>
                    </th>
                    <td>
                      <span className={`shelf is-${enShelf.state}`}>{SHELF_TEXT[enShelf.state]}</span>
                      {enShelf.why && <span className="small muted why"> · {enShelf.why}</span>}
                    </td>
                    <td>
                      <span className={`shelf is-${arShelf.state}`}>{SHELF_TEXT[arShelf.state]}</span>
                      {arShelf.why && <span className="small muted why"> · {arShelf.why}</span>}
                    </td>
                    <td className="actions-cell">
                      {!readOnly && edition(lvl, 'en') && (
                        <button type="button" className="btn small ghost" onClick={() => void setLevelShown(lvl, !levelOn)}>
                          {levelOn ? 'Seviyeyi raftan kaldır' : 'Seviyeyi rafa çıkar'}
                        </button>
                      )}
                      {!readOnly && !arabicOff && edition(lvl, 'ar') && (
                        <button type="button" className="btn small ghost" onClick={() => setArabicLevelShown(lvl, !arLevelOn)}>
                          {arLevelOn ? 'Arapçasını gizle' : 'Arapçasını aç'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {draft && isDirty(draft) && (
          <div className="notice info row" style={{ marginTop: 10, justifyContent: 'space-between' }}>
            <span>Kitap ayarlarında kaydedilmemiş değişiklik var.</span>
            <span className="row">
              <button type="button" className="btn primary small" onClick={() => void saveAll()}>
                Kaydet
              </button>
              <button type="button" className="btn ghost small" onClick={() => revertDraft(STORIES_PATH)}>
                Geri al
              </button>
            </span>
          </div>
        )}
      </section>

      <div className="grid two" style={{ marginTop: 16 }}>
        <section className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>Bölümler · {chosen}</h2>
            <div className="segmented small" role="tablist" aria-label="Seviye">
              {levels.map(item => (
                <button key={item} type="button" role="tab" aria-selected={item === chosen} onClick={() => setLevel(item)}>
                  {item}
                </button>
              ))}
            </div>
          </div>
          {en ? <ChapterGrid storyId={storyId} level={chosen} pages={en.pages} arPages={ar?.pages} /> : <p className="muted">Bu seviyenin İngilizce dosyası yok.</p>}
        </section>

        <section className="card">
          <h2>Adı ve açıklaması</h2>
          <p className="small muted">Kitap rafında ve kapakta görünür; bütün seviyeler için ortaktır.</p>
          <TextField label="Adı (İngilizce)" value={story.text.en?.name ?? ''} onChange={text => setText('en', 'name', text)} path="en.name" ctx={{ language: 'en', level: 'B1', readOnly }} checks={false} />
          <TextField label="Kısa açıklama (İngilizce)" value={story.text.en?.description ?? ''} onChange={text => setText('en', 'description', text)} path="en.description" ctx={{ language: 'en', level: 'B1', readOnly }} long />
          <TextField label="Adı (Arapça)" value={story.text.ar?.name ?? ''} onChange={text => setText('ar', 'name', text)} path="ar.name" ctx={{ language: 'ar', level: 'B1', readOnly }} checks={false} />
          <TextField label="Kısa açıklama (Arapça)" value={story.text.ar?.description ?? ''} onChange={text => setText('ar', 'description', text)} path="ar.description" ctx={{ language: 'ar', level: 'B1', readOnly }} long />
          <p className="small muted" style={{ marginTop: 12 }}>
            Yeni seviye ya da yeni kitap “Yeni kitap” sayfasından Word dosyasıyla eklenir. Kapak resmi uygulamanın kodunda durur; değiştirmek için Claude’a
            yazın.
          </p>
        </section>
      </div>
    </div>
  );
};

const ChapterGrid = ({ storyId, level, pages, arPages }: { storyId: string; level: string; pages: { id: number; type: string; title: string; quick: number; focus: number; wordNotes: number; audio: string }[]; arPages?: { audio: string }[] }) => {
  const [images, setImages] = useState<Record<number, ChapterFile>>({});
  useEffect(() => {
    let live = true;
    setImages({});
    chapterFiles(storyId, level, 'image')
      .then(found => live && setImages(found))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [storyId, level]);
  return (
    <div className="chapter-grid">
      {pages.map((page, index) => {
        const story = page.type === 'story';
        const arAudio = arPages?.[index]?.audio;
        const stale = page.audio === 'stale' || arAudio === 'stale';
        return (
          <a key={page.id} className="chapter-card" href={`#/duzenle/${storyId}/${level.toLowerCase()}/${index + 1}?dil=en`}>
            <span className="thumb" aria-hidden="true">
              {story && images[page.id] ? <img src={thumb(images[page.id].url, 240)} alt="" loading="lazy" /> : <span>{story ? page.id : '•'}</span>}
            </span>
            <span className="body">
              <b>{story ? `${page.id}. ${page.title}` : PAGE_TYPES[page.type] ?? page.title}</b>
              {story && (
                <span className="facts small muted">
                  {page.quick + page.focus} alıştırma · {page.wordNotes} kelime notu
                  {stale && (
                    <span className="chip bad">
                      <IconSound size={12} /> ses eski
                    </span>
                  )}
                </span>
              )}
            </span>
          </a>
        );
      })}
    </div>
  );
};
