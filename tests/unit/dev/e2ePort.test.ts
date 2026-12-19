import { createServer, type Server } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  assertPortFree,
  E2E_PORT,
  isPortInUse,
  portBusyMessage,
} from '../../../scripts/e2ePort.ts';

function listen(host: string): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('no TCP address');
      resolve({ server, port: address.port });
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
}

describe('e2e port check', () => {
  it('does not use the manual preview port', () => {
    expect(E2E_PORT).not.toBe(4173);
  });

  it('sees a server on IPv4 loopback, and a free port once it is closed', async () => {
    const { server, port } = await listen('127.0.0.1');
    expect(isPortInUse(port)).toBe(true);
    expect(() => {
      assertPortFree(port);
    }).toThrow(portBusyMessage(port));
    await close(server);
    expect(isPortInUse(port)).toBe(false);
    expect(() => {
      assertPortFree(port);
    }).not.toThrow();
  });

  it('sees a server on IPv6 loopback only (how vite preview binds localhost)', async () => {
    let listening: { server: Server; port: number };
    try {
      listening = await listen('::1');
    } catch {
      return; // No IPv6 on this machine.
    }
    expect(isPortInUse(listening.port)).toBe(true);
    await close(listening.server);
  });

  it('names the port and how to stop the server', () => {
    const message = portBusyMessage(4370);
    expect(message).toContain('Port 4370');
    expect(message).toContain('taskkill');
    expect(message).toContain('lsof');
  });
});
