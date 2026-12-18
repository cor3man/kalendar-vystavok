// Guard for every emulator test (SPEC 7.2): tests run only against the Emulator Suite with a
// `demo-` project id, so they can never touch the real Firebase project.
import { isDemoProject } from '../../src/firebase/config.ts';

export const TEST_PROJECT_ID = 'demo-kalendar';

/** Throws unless the Firestore emulator is configured and the project id is a demo one. */
export function assertEmulatorEnv(
  projectId: string = TEST_PROJECT_ID,
  env: NodeJS.ProcessEnv = process.env,
): { host: string; port: number } {
  if (!isDemoProject(projectId)) {
    throw new Error(`Emulator tests need a demo- project id, got "${projectId}"`);
  }
  const hostPort = env.FIRESTORE_EMULATOR_HOST;
  const match = hostPort === undefined ? null : /^(.+):(\d+)$/.exec(hostPort);
  if (match?.[1] === undefined || match[2] === undefined) {
    throw new Error(
      'FIRESTORE_EMULATOR_HOST is not set: run the emulator tests with `npm run test:firebase`',
    );
  }
  return { host: match[1], port: Number(match[2]) };
}
