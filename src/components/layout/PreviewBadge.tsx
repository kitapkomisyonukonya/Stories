import { useLanguage } from '../../contexts/LanguageContext';
import { exitPreviewMode, previewMode } from '../../lib/previewMode';

/** A small mark on the library while preview mode shows hidden books, with a way out. */
export function PreviewBadge() {
  const { language } = useLanguage();
  if (!previewMode) return null;
  const ar = language === 'ar';
  return (
    <div
      dir={ar ? 'rtl' : 'ltr'}
      className="fixed bottom-3 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-300/50 bg-[#2a1d0c]/90 px-3 py-1.5 text-xs text-amber-100 shadow-lg backdrop-blur"
      role="status"
    >
      <span className="h-2 w-2 rounded-full bg-amber-300" aria-hidden="true" />
      <span>{ar ? 'وضع المعاينة: تظهر الكتب غير المنشورة' : 'Preview mode: unpublished books shown'}</span>
      <button
        type="button"
        onClick={exitPreviewMode}
        className="rounded-full border border-amber-300/40 px-2 py-0.5 text-amber-200 hover:bg-amber-300/10"
      >
        {ar ? 'خروج' : 'Exit'}
      </button>
    </div>
  );
}
