// The e2e preview ports (playwright.config.ts). Playwright never reuses a server there: every run
// builds and serves the current code itself, and a busy port fails the run at once.
import { spawnSync } from 'node:child_process';

/** Only e2e runs use this port; `npm run preview` stays on 4173. */
export const E2E_PORT = 4370;

/** The `emulator` build of the e2e run (SPEC 7.2). */
export const E2E_EMULATOR_PORT = 4371;

const HOSTS = ['127.0.0.1', '::1'];

// Runs in a child process so the check stays synchronous (the Playwright config is synchronous).
// Exit 1 when any host accepts a connection, 0 when none does.
const PROBE = `
const net = require('node:net');
const [port, ...hosts] = process.argv.slice(1);
let pending = hosts.length;
let busy = false;
for (const host of hosts) {
  let settled = false;
  const socket = net.connect({ port: Number(port), host });
  const done = (accepted) => {
    if (settled) return;
    settled = true;
    busy ||= accepted;
    socket.destroy();
    if (--pending === 0) process.exit(busy ? 1 : 0);
  };
  socket.setTimeout(1000);
  socket.once('connect', () => done(true));
  socket.once('error', () => done(false));
  socket.once('timeout', () => done(false));
}
`;

/** True when something accepts connections on the port (IPv4 or IPv6 loopback). */
export function isPortInUse(port: number): boolean {
  const result = spawnSync(process.execPath, ['-e', PROBE, String(port), ...HOSTS], {
    timeout: 5000,
  });
  if (result.status === 0) return false;
  if (result.status === 1) return true;
  throw new Error(`Could not check port ${String(port)}: ${String(result.error ?? result.status)}`);
}

export function portBusyMessage(port: number): string {
  const p = String(port);
  return [
    `Port ${p} (e2e preview server) is already in use.`,
    'Probably a stale server from an earlier run. Tests never reuse it, because it may serve an old dist/.',
    `Stop it and run again. Windows: netstat -ano | findstr :${p}, then taskkill /PID <pid> /F.`,
    `macOS/Linux: lsof -i :${p}, then kill <pid>.`,
  ].join('\n');
}

export function assertPortFree(port: number): void {
  if (isPortInUse(port)) throw new Error(portBusyMessage(port));
}
