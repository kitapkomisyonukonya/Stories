import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type FeedbackItem, type HistoryCommit, type StatsDay } from '../api';
import { IconBooks, IconChart, IconCheck, IconChevron, IconClock, IconEyeOff, IconInbox, IconSend, IconSound, IconSparkDoc, IconWarn } from '../icons';
import { navigate } from '../router';
import { dirtyDrafts, saveAll, storyName, useStore, type EditionSummary } from '../store';
import { timeAgo } from '../util';
import { shelfOf } from '../visibility';

/**
 * "Bugün": the first page answers "what needs me now?". Each line is one job with the button that
 * does it; below it, how the pilot is going this week and what was published last.
 */

export const FEEDBACK_SEEN_KEY = 'panel:feedback-seen';
const readSeen = () => {
  try {
    return window.localStorage.getItem(FEEDBACK_SEEN_KEY) ?? '';
  } catch {
    return '';
  }
};

const turkeyToday = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
const daysBefore = (day: string, count: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - count);
  return date.toISOString().slice(0, 10);
};
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('tr-TR', { weekday: 'short' });
const number = (value: number) => value.toLocaleString('tr-TR');

interface Job {
  key: string;
  icon: ReactNode;
  tone: 'bad' | 'warn' | 'info';
  title: ReactNode;
  detail?: ReactNode;
  action: { label: string; run: () => void };
}

type StaleItem = { item: EditionSummary; page: EditionSummary['pages'][number]; index: number };

export const Home = () => {
  const summary = useStore(state => state.summary);
  const stories = useStore(state => state.stories);
  const member = useStore(state => state.member);
  const basket = useStore(state => state.basket);
  const baskets = useStore(state => state.baskets);
  const drafts = useStore(state => state.drafts);
  const config = useStore(state => state.config);
  const [days, setDays] = useState<StatsDay[] | null>(null);
  const [feedback, setFeedback] = useState<FeedbackItem[] | null>(null);
  const [commits, setCommits] = useState<HistoryCommit[] | null>(null);
  const [openAudio, setOpenAudio] = useState<'stale' | 'minor' | null>(null);
  const admin = Boolean(member?.approve);

  useEffect(() => {
    if (!config) return;
    api.stats().then(result => setDays(result.days), () => setDays([]));
    api.feedback().then(result => setFeedback(result.entries), () => setFeedback([]));
    api.history().then(result => setCommits(result.commits.slice(0, 5)), () => setCommits([]));
  }, [config]);

  const audio = useMemo(() => {
    const list: { stale: StaleItem[]; minor: StaleItem[] } = { stale: [], minor: [] };
    for (const item of summary ?? [])
      item.pages.forEach((page, index) => {
        if (page.audio === 'stale' || page.audio === 'minor') list[page.audio].push({ item, page, index });
      });
    return list;
  }, [summary]);

  // Editions written but kept off the shelf: the next things that could be opened.
  const hiddenCount = useMemo(() => {
    if (!summary || !stories) return 0;
    return summary.filter(item => {
      const story = stories.find(entry => entry.id === item.storyId);
      return story && shelfOf(story, item.level, item.language, true).state === 'hidden';
    }).length;
  }, [summary, stories]);

  const unsaved = dirtyDrafts(drafts).length;
  const waiting = (baskets ?? []).filter(item => item.owner !== member?.id && (item.files.length > 0 || item.media.length > 0));
  const mine = (basket?.files.length ?? 0) + (basket?.media.length ?? 0);
  const seen = readSeen();
  const newFeedback = (feedback ?? []).filter(item => item.at > seen);

  const jobs: Job[] = [];
  if (unsaved > 0)
    jobs.push({
      key: 'unsaved',
      icon: <IconWarn size={18} />,
      tone: 'bad',
      title: `${unsaved} dosyada kaydedilmemiş değişiklik var`,
      detail: 'Kaydetmeden sekmeyi kapatırsanız kaybolur.',
      action: { label: 'Kaydet', run: () => void saveAll() },
    });
  if (basket?.rejected)
    jobs.push({
      key: 'rejected',
      icon: <IconWarn size={18} />,
      tone: 'bad',
      title: `${basket.rejected.by} sepetinizi geri çevirdi`,
      detail: `“${basket.rejected.reason}”`,
      action: { label: 'Sepete bak', run: () => navigate('/onay') },
    });
  if (admin && waiting.length > 0)
    jobs.push({
      key: 'waiting',
      icon: <IconInbox size={18} />,
      tone: 'warn',
      title: waiting.length === 1 ? `${waiting[0].ownerName} onay bekliyor` : `${waiting.length} kişinin sepeti onay bekliyor`,
      detail: waiting.map(item => `${item.ownerName}: ${item.files.length + item.media.length} değişiklik, ${timeAgo(item.updatedAt)}`).join(' · '),
      action: { label: 'İncele ve yayınla', run: () => navigate('/onay') },
    });
  if (mine > 0)
    jobs.push({
      key: 'mine',
      icon: <IconInbox size={18} />,
      tone: 'info',
      title: `Sepetinizde ${mine} değişiklik var`,
      detail: admin ? 'Yayınlayınca hepsi tek seferde önizleme sitesine geçer.' : basket?.submitted ? 'Onaya gönderildi, yönetici bakacak.' : 'Bakıp onaya gönderin.',
      action: { label: admin ? 'Yayınla' : 'Sepete git', run: () => navigate('/onay') },
    });
  if (newFeedback.length > 0)
    jobs.push({
      key: 'feedback',
      icon: <IconSend size={18} />,
      tone: 'info',
      title: newFeedback.length === 1 ? '1 yeni geri bildirim' : `${newFeedback.length} yeni geri bildirim`,
      detail: newFeedback
        .slice(0, 2)
        .map(item => (item.problems || item.liked || item.ideas).slice(0, 90))
        .filter(Boolean)
        .map(text => `“${text}”`)
        .join(' · '),
      action: { label: 'Oku', run: () => navigate('/geri-bildirim') },
    });
  if (audio.stale.length > 0)
    jobs.push({
      key: 'stale',
      icon: <IconSound size={18} />,
      tone: 'warn',
      title: `${audio.stale.length} bölümün metni seslendirildikten sonra değişti`,
      detail: 'Kayıtta ne var, ekranda ne var: aşağıda yan yana.',
      action: { label: openAudio === 'stale' ? 'Gizle' : 'Göster', run: () => setOpenAudio(value => (value === 'stale' ? null : 'stale')) },
    });
  if (audio.minor.length > 0)
    jobs.push({
      key: 'minor',
      icon: <IconSound size={18} />,
      tone: 'info',
      title: `${audio.minor.length} kayıtta bir iki harflik yazım farkı var`,
      detail: 'Marwa / Marwah gibi. Çoğu kulağa aynı gelir; dinleyip “kayıt doğru” deyin ya da yeniden seslendirin.',
      action: { label: openAudio === 'minor' ? 'Gizle' : 'Göster', run: () => setOpenAudio(value => (value === 'minor' ? null : 'minor')) },
    });

  const week = useMemo(() => {
    if (!days) return null;
    const today = turkeyToday();
    const range = Array.from({ length: 7 }, (_, index) => daysBefore(today, 6 - index));
    const byDay = new Map(days.map(day => [day.day, day]));
    const list = range.map(day => ({ day, visits: byDay.get(day)?.visits ?? 0 }));
    const inWeek = days.filter(day => day.day >= range[0]);
    const total = (key: 'visits' | 'newDevices' | 'installs' | 'bookOpens') => inWeek.reduce((sum, day) => sum + (Number(day[key]) || 0), 0);
    return { list, visits: total('visits'), newDevices: total('newDevices'), installs: total('installs'), bookOpens: total('bookOpens'), any: days.length > 0 };
  }, [days]);
  const weekFeedback = useMemo(() => {
    if (!feedback) return null;
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const list = feedback.filter(item => item.at >= since);
    const scores = list.map(item => item.ratings.overall).filter((value): value is number => typeof value === 'number');
    return { count: list.length, average: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null };
  }, [feedback]);
  const top = Math.max(1, ...(week?.list.map(item => item.visits) ?? [1]));

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Bugün</h1>
          <p>{member?.name ? `Merhaba ${member.name.split(' ')[0]}. ` : ''}Sırası gelen işler en üstte; her birinin yanında onu yapan düğme var.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => navigate('/kitaplar')}>
            <IconBooks size={16} /> Bir kitabı düzenle
          </button>
          {member?.role !== 'viewer' && (
            <button type="button" className="btn" onClick={() => navigate('/yeni-kitap')}>
              <IconSparkDoc size={16} /> Yeni kitap
            </button>
          )}
        </div>
      </div>

      {config && !config.proposals && (
        <div className="notice warn" style={{ marginBottom: 16 }}>
          <IconWarn size={16} />
          <span>Panelin GitHub bağlantısı kurulmadı: her şeyi görebilir ve deneyebilirsiniz, ama kaydetmek bağlantı kurulunca açılır.</span>
        </div>
      )}

      <section className="card jobs" aria-label="Sırası gelen işler">
        <h2>Sırası gelen işler</h2>
        {!summary ? (
          <p className="muted">Yükleniyor…</p>
        ) : jobs.length === 0 ? (
          <div className="all-clear">
            <IconCheck size={20} />
            <div>
              <b>Bekleyen iş yok.</b>
              <p className="small muted">Onay bekleyen sepet, yeni geri bildirim ya da sesi eski kalan bölüm yok.</p>
            </div>
          </div>
        ) : (
          <ul className="job-list">
            {jobs.map(job => (
              <li key={job.key} className={`job ${job.tone}`}>
                <span className="job-icon" aria-hidden="true">
                  {job.icon}
                </span>
                <span className="grow">
                  <b>{job.title}</b>
                  {job.detail && <span className="small muted">{job.detail}</span>}
                  {(job.key === 'stale' || job.key === 'minor') && openAudio === job.key && <AudioList items={audio[job.key]} />}
                </span>
                <button type="button" className={`btn small${job.tone === 'bad' ? ' primary' : ''}`} onClick={job.action.run}>
                  {job.action.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid two" style={{ marginTop: 16 }}>
        <section className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>
              <IconChart size={18} /> Pilotun bu haftası
            </h2>
            <a className="small" href="#/istatistik">
              Bütün sayılar <IconChevron size={12} />
            </a>
          </div>
          {!week ? (
            <p className="muted">Yükleniyor…</p>
          ) : !week.any ? (
            <p className="muted">Henüz sayı yok. Sayaç 27 Kasım 2026&apos;da başladı; ilk ziyaretlerle burada görünür.</p>
          ) : (
            <>
              <div className="pulse">
                <div>
                  <b>{number(week.visits)}</b>
                  <span>ziyaret</span>
                </div>
                <div>
                  <b>{number(week.newDevices)}</b>
                  <span>yeni cihaz</span>
                </div>
                <div>
                  <b>{number(week.installs)}</b>
                  <span>ana ekrana ekleme</span>
                </div>
                <div>
                  <b>{weekFeedback ? number(weekFeedback.count) : '…'}</b>
                  <span>geri bildirim{weekFeedback?.average ? ` · ort. ${weekFeedback.average.toFixed(1)}/5` : ''}</span>
                </div>
              </div>
              <div className="spark" aria-label="Son 7 günün ziyaretleri">
                {week.list.map(item => (
                  <span key={item.day} title={`${item.day}: ${item.visits} ziyaret`}>
                    <i style={{ height: `${Math.max(4, (item.visits / top) * 100)}%` }} />
                    <small>{shortDay(item.day)}</small>
                  </span>
                ))}
              </div>
            </>
          )}
        </section>

        <section className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>
              <IconClock size={18} /> Son yayınlananlar
            </h2>
            <a className="small" href="#/gecmis">
              Geçmiş <IconChevron size={12} />
            </a>
          </div>
          {!commits ? (
            <p className="muted">Yükleniyor…</p>
          ) : commits.length === 0 ? (
            <p className="muted">Panelden henüz bir şey yayınlanmadı.</p>
          ) : (
            <ul className="list plain recent">
              {commits.map(commit => (
                <li key={commit.sha}>
                  <span className="grow">{commit.message.split('\n')[0]}</span>
                  {commit.date && <span className="small muted">{timeAgo(commit.date)}</span>}
                </li>
              ))}
            </ul>
          )}
          <a className="hidden-shelf" href="#/durum">
            <IconEyeOff size={16} />
            <span className="grow">
              <b>{hiddenCount} baskı rafta değil</b>
              <span className="small muted">Yazılmış ama gizli seviye ve diller. Hangisi açılmaya hazır, Durum tablosunda görünür.</span>
            </span>
            <IconChevron size={14} />
          </a>
        </section>
      </div>
    </div>
  );
};

const AudioList = ({ items }: { items: StaleItem[] }) => (
  <ul className="audio-list">
    {items.map(({ item, page, index }) => (
      <li key={`${item.edition}-${page.id}`}>
        <a href={`#/duzenle/${item.storyId}/${item.level.toLowerCase()}/${index + 1}?dil=${item.language}&yer=ses`}>
          {storyName(item.storyId)} · {item.level} · {item.language === 'ar' ? 'Arapça' : 'İngilizce'} · {page.id}. bölüm
        </a>
        {page.audioDiff && (
          <span className="diff-pair small">
            <del dir="auto">{page.audioDiff.recorded || '—'}</del>
            <ins dir="auto">{page.audioDiff.shown || '—'}</ins>
          </span>
        )}
      </li>
    ))}
  </ul>
);
