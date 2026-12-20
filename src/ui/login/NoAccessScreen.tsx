import { ru } from '../../i18n/ru.ts';
import { useCalendarStore } from '../../state/storeContext.ts';
import styles from '../start/screens.module.css';
import { SignOutButton } from './SignOutButton.tsx';

/** SPEC 4.10, 5.13: signed in, but the account is not allowed to use the data. */
export function NoAccessScreen() {
  const email = useCalendarStore((s) => s.user?.email ?? '');

  return (
    <section className={styles.screen} data-testid="no-access">
      <h2 className={styles.title}>{ru.noAccess.title}</h2>
      <p role="alert">
        {ru.account.signedInAs} <strong data-testid="signed-in-email">{email}</strong>
      </p>
      <div className={styles.choices}>
        <div>
          <SignOutButton primary />
        </div>
      </div>
    </section>
  );
}
