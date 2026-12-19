import { ru } from '../../i18n/ru.ts';
import type { StartupErrorKind } from '../../state/store.ts';
import { useCalendarStore } from '../../state/storeContext.ts';
import controls from '../common/controls.module.css';
import styles from './screens.module.css';

/** SPEC 4.10: a start-up step failed. «Выйти» and the timeouts come with the login in M11. */
export function StartupErrorScreen({
  error,
  details,
}: {
  error: StartupErrorKind;
  details: string;
}) {
  const retry = useCalendarStore((s) => s.retry);

  return (
    <section className={styles.screen} data-testid="startup-error" data-error={error}>
      <h2 className={styles.title}>{ru.startup.title}</h2>
      <p role="alert">{ru.startup.reasons[error]}</p>
      <div className={styles.choices}>
        <div>
          <button
            type="button"
            className={[controls.button, controls.primary].join(' ')}
            onClick={() => void retry()}
          >
            {ru.startup.retry}
          </button>
        </div>
      </div>
      <details className={styles.details}>
        <summary>{ru.startup.details}</summary>
        <pre>{details}</pre>
      </details>
    </section>
  );
}
