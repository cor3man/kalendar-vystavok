import { ru } from '../../i18n/ru.ts';
import type { StartupErrorReason } from '../../state/startup.ts';
import { useCalendarStore } from '../../state/storeContext.ts';
import controls from '../common/controls.module.css';
import { SignOutButton } from '../login/SignOutButton.tsx';
import styles from './screens.module.css';

/** SPEC 4.10: a start-up step failed or timed out; every way out is offered. */
export function StartupErrorScreen({
  error,
  details,
}: {
  error: StartupErrorReason;
  details: string;
}) {
  const retry = useCalendarStore((s) => s.retry);
  const signedIn = useCalendarStore((s) => s.user !== null);

  return (
    <section className={styles.screen} data-testid="startup-error" data-error={error}>
      <h2 className={styles.title}>{ru.startup.title}</h2>
      <p role="alert">{ru.startup.reasons[error]}</p>
      <div className={styles.actions}>
        <button
          type="button"
          className={[controls.button, controls.primary].join(' ')}
          onClick={() => void retry()}
        >
          {ru.startup.retry}
        </button>
        {signedIn && <SignOutButton />}
      </div>
      <details className={styles.details}>
        <summary>{ru.startup.details}</summary>
        <pre>{details}</pre>
      </details>
    </section>
  );
}
