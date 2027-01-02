import { useEffect } from 'react';
import { useToast } from '../contexts/ToastContext';
import { FILES_SAVED_EVENT } from '../utils/saveFile';

/**
 * Says where a file went. A browser shows a download of its own; a window shows
 * nothing at all, so a backup was saved and looked as if it had not been.
 */
export default function FilesSavedNotice(): null {
  const { showSuccess } = useToast();

  useEffect(() => {
    const say = (event: Event): void => {
      const names: unknown = event instanceof CustomEvent ? event.detail : null;
      if (!Array.isArray(names) || names.length === 0) return;
      const what = names.length === 1 ? String(names[0]) : `${names.length} files`;
      showSuccess(`Look in your Downloads folder for ${what}.`, 'Saved');
    };
    window.addEventListener(FILES_SAVED_EVENT, say);
    return () => window.removeEventListener(FILES_SAVED_EVENT, say);
  }, [showSuccess]);

  return null;
}
