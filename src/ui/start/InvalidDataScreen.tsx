import { ru } from '../../i18n/ru.ts';
import { useCalendarStore } from '../../state/storeContext.ts';
import controls from '../common/controls.module.css';
import styles from './screens.module.css';

/**
 * SPEC 4.4: the stored data fails validation and is never overwritten. «Выйти» and «Загрузить из
 * файла» come with the login in M11.
 */
export function InvalidDataScreen({ issues }: { issues: readonly string[] }) {
  const retry = useCalendarStore((s) => s.retry);

  return (
    <section className={styles.screen} data-testid="invalid-screen">
      <h2 className={styles.title}>{ru.invalid.title}</h2>
      <p role="alert">{ru.invalid.text}</p>
      <div className={styles.choices}>
        <div>
          <button
            type="button"
            className={[controls.button, controls.primary].join(' ')}
            onClick={() => void retry()}
          >
            {ru.invalid.retry}
          </button>
        </div>
      </div>
      <details className={styles.details}>
        <summary>{ru.invalid.details}</summary>
        <pre>{issues.join('\n')}</pre>
      </details>
    </section>
  );
}
