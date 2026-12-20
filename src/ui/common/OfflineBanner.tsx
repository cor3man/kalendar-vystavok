import { ru } from '../../i18n/ru.ts';
import { useCalendarStore } from '../../state/storeContext.ts';
import styles from './Banner.module.css';

/** SPEC 4.6: no connection; the data is read-only until it is back. */
export function OfflineBanner() {
  const offline = useCalendarStore((s) => s.offline && s.phase.kind === 'ready');
  if (!offline) return null;
  return (
    <div className={styles.banner} role="status" data-testid="offline-banner">
      <p className={styles.text}>{ru.offline}</p>
    </div>
  );
}
