/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/vanillajs" />

declare const __APP_VERSION__: string;

declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}

/** Test hooks injected by Playwright before the app loads (SPEC 7.2). */
interface KalendarTestFlags {
  storage?: 'memory';
  /** A data file (JSON text) to start from instead of an empty database. */
  initialData?: string;
  /** Nobody signed in: the storage is denied (start-up error flows). */
  signedOut?: boolean;
  /** Raw documents to start from, e.g. invalid data. */
  documents?: import('./storage/memoryStorage.ts').MemoryDocuments;
  /** Set by the app: the memory storage, so tests can simulate other users and failures. */
  memory?: import('./storage/memoryStorage.ts').MemoryStorage;
}

interface Window {
  __KALENDAR_TEST__?: KalendarTestFlags;
}
