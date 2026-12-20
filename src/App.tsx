import styles from './App.module.css';
import { formatVersion } from './appInfo.ts';
import { appVersion } from './version.ts';
import { ru } from './i18n/ru.ts';
import { useCalendarStore } from './state/storeContext.ts';
import { ConflictDialog } from './ui/common/ConflictDialog.tsx';
import { OfflineBanner } from './ui/common/OfflineBanner.tsx';
import { ReadOnlyBanner } from './ui/common/ReadOnlyBanner.tsx';
import { SaveErrorBanner } from './ui/common/SaveErrorBanner.tsx';
import { UpdateBanner } from './ui/common/UpdateBanner.tsx';
import { Toolbar } from './ui/toolbar/Toolbar.tsx';
import { EditingDialogs } from './ui/main/EditingDialogs.tsx';
import { MainScreen } from './ui/main/MainScreen.tsx';
import { LoginScreen } from './ui/login/LoginScreen.tsx';
import { NoAccessScreen } from './ui/login/NoAccessScreen.tsx';
import { InvalidDataScreen } from './ui/start/InvalidDataScreen.tsx';
import { StartupErrorScreen } from './ui/start/StartupErrorScreen.tsx';

function Screen() {
  const phase = useCalendarStore((s) => s.phase);
  switch (phase.kind) {
    case 'loading':
      return (
        <p className={styles.loading} role="status">
          {ru.loading}
        </p>
      );
    case 'login':
      return <LoginScreen signingIn={phase.signingIn} error={phase.error} />;
    case 'noAccess':
      return <NoAccessScreen />;
    case 'error':
      return <StartupErrorScreen error={phase.error} details={phase.details} />;
    case 'invalid':
      return <InvalidDataScreen issues={phase.issues} />;
    case 'ready':
      return <MainScreen />;
  }
}

export function App() {
  const ready = useCalendarStore((s) => s.phase.kind === 'ready');
  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <h1 className={styles.title}>{ru.appName}</h1>
        {ready && <Toolbar />}
      </header>
      <UpdateBanner />
      <OfflineBanner />
      <ReadOnlyBanner />
      <SaveErrorBanner />
      <main className={styles.main}>
        <Screen />
      </main>
      {ready && <EditingDialogs />}
      <ConflictDialog />
      <footer className={styles.footer}>
        {ru.versionLabel} <span data-testid="app-version">{formatVersion(appVersion)}</span>
      </footer>
    </div>
  );
}
