import type { SignInError } from '../../firebase/session.ts';
import { ru } from '../../i18n/ru.ts';
import { useCalendarStore } from '../../state/storeContext.ts';
import controls from '../common/controls.module.css';
import styles from '../start/screens.module.css';

/** SPEC 5.13: nobody is signed in; Google popup sign-in, with a notice after a sign-out (4.6). */
export function LoginScreen({
  signingIn,
  error,
}: {
  signingIn: boolean;
  error: SignInError | null;
}) {
  const signIn = useCalendarStore((s) => s.signIn);
  const notice = useCalendarStore((s) => s.loginNotice);

  return (
    <section className={styles.screen} data-testid="login-screen">
      <h2 className={styles.title}>{ru.login.title}</h2>
      {notice !== null && (
        <p className={styles.notice} role="alert" data-testid="login-notice" data-notice={notice}>
          {ru.login.notices[notice]}
        </p>
      )}
      <div className={styles.choices}>
        <div>
          <button
            type="button"
            className={[controls.button, controls.primary].join(' ')}
            disabled={signingIn}
            onClick={() => void signIn()}
          >
            {signingIn ? ru.login.signingIn : ru.login.signIn}
          </button>
        </div>
      </div>
      {error !== null && (
        <>
          <p role="alert" data-testid="login-error" data-error={error.kind}>
            {ru.login.errors[error.kind]}
          </p>
          {error.kind === 'failed' && error.details !== '' && (
            <details className={styles.details}>
              <summary>{ru.login.details}</summary>
              <pre>{error.details}</pre>
            </details>
          )}
        </>
      )}
    </section>
  );
}
