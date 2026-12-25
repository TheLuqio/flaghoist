import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FlagClient, type FlagClientOptions } from '../src/index.js';

const user = { id: 'user-1' };
const flagSet = (enabled: boolean, revision = 1) => ({
  revision,
  flags: [{ key: 'sale', enabled, percentage: 100, rules: [] }],
});
const event = (data: unknown) => `event: flags\ndata: ${JSON.stringify(data)}\n\n`;

type Handler = (request: IncomingMessage, response: ServerResponse) => void;
let server: Server;
let stream: Handler;
let poll: Handler;
let requests: string[];
let client: FlagClient | undefined;

beforeEach(async () => {
  requests = [];
  poll = (_, response) => response.writeHead(500).end();
  server = createServer((request, response) => {
    requests.push(request.url!);
    (request.url === '/sdk/v1/stream' ? stream : poll)(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterEach(() => {
  client?.close();
  server.closeAllConnections();
  server.close();
});

function connect(options: Partial<FlagClientOptions> = {}): FlagClient {
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}/`;
  client = new FlagClient({ url, sdkKey: 'key', retryMs: 10, maxRetryMs: 20, ...options });
  return client;
}

it('follows changes live', async () => {
  let live!: ServerResponse;
  stream = (request, response) => {
    expect(request.headers.authorization).toBe('Bearer key');
    live = response;
    response.write(event(flagSet(false)));
  };
  const flags = connect();
  const changed = vi.fn();
  flags.onChange(changed);
  expect(await flags.ready()).toBe(true);
  expect(flags.isOn('sale', user, true)).toBe(false);

  changed.mockClear();
  live.write(event(flagSet(true, 2)));
  await vi.waitFor(() => expect(flags.isOn('sale', user)).toBe(true));
  expect(changed).toHaveBeenCalledOnce();
});

it('puts events back together when the network splits them', async () => {
  const set = flagSet(true);
  set.flags[0]!.key = 'grüße-🚩';
  const bytes = Buffer.from(event(set));
  stream = async (_, response) => {
    for (const byte of bytes) {
      response.write(Buffer.from([byte]));
      await new Promise(setImmediate);
    }
  };
  const flags = connect();
  await flags.ready();
  expect(flags.isOn('grüße-🚩', user)).toBe(true);
});

it('uses the fallback while the server is down, without throwing', async () => {
  stream = (_, response) => response.writeHead(500).end();
  const flags = connect();
  expect(await flags.ready(50)).toBe(false);
  expect(flags.isOn('sale', user)).toBe(false);
  expect(flags.isOn('sale', user, true)).toBe(true);
});

it('keeps the last flags when the connection drops, then reconnects', async () => {
  let connections = 0;
  stream = (_, response) => {
    connections++;
    if (connections === 1) response.end(event(flagSet(true)));
    else if (connections < 4) response.destroy();
    else response.write(event(flagSet(false, 2)));
  };
  const flags = connect();
  const whileRetrying: boolean[] = [];
  flags.onChange(() => {
    if (flags.status === 'retrying') whileRetrying.push(flags.isOn('sale', user));
  });
  await vi.waitFor(() => expect(connections).toBe(4));
  await vi.waitFor(() => expect(flags.isOn('sale', user)).toBe(false));
  expect(flags.status).toBe('live');
  expect(whileRetrying).toEqual([true]);
});

it('falls back to polling when streams are blocked', async () => {
  stream = (_, response) => response.writeHead(503).end();
  poll = (request, response) => {
    if (request.headers['if-none-match'] === 'W/"7"') response.writeHead(304).end();
    else response.end(JSON.stringify(flagSet(true, 7)));
  };
  const flags = connect();
  expect(await flags.ready()).toBe(true);
  expect(flags.isOn('sale', user)).toBe(true);
  const isPoll = (url: string) => url === '/sdk/v1/flags';
  await vi.waitFor(() => expect(requests.filter(isPoll).length).toBeGreaterThan(2));
  expect(flags.isOn('sale', user)).toBe(true);
});

it('reconnects when the server goes silent', async () => {
  stream = (_, response) => response.write(event(flagSet(true)));
  connect({ silenceMs: 50 });
  await vi.waitFor(() =>
    expect(requests.filter((url) => url === '/sdk/v1/stream').length).toBeGreaterThan(2),
  );
});

it('stays connected as long as heartbeats arrive', async () => {
  stream = (_, response) => {
    response.write(event(flagSet(true)));
    const timer = setInterval(() => response.write(': still here\n\n'), 20);
    response.on('close', () => clearInterval(timer));
  };
  connect({ silenceMs: 150 });
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(requests).toEqual(['/sdk/v1/stream']);
});

it('gives up on a wrong key', async () => {
  stream = (_, response) => response.writeHead(401).end();
  const flags = connect();
  expect(await flags.ready()).toBe(false);
  expect(flags.status).toBe('rejected');
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(requests).toHaveLength(1);
});

it('stops everything on close', async () => {
  let closed = false;
  stream = (_, response) => {
    response.write(event(flagSet(true)));
    response.on('close', () => (closed = true));
  };
  const flags = connect();
  await flags.ready();
  flags.close();
  await vi.waitFor(() => expect(closed).toBe(true));
  expect(flags.status).toBe('closed');
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(requests).toHaveLength(1);
});

it('survives a listener that throws', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  stream = (_, response) => response.write(event(flagSet(true)));
  const flags = connect();
  const second = vi.fn();
  flags.onChange(() => {
    throw new Error('bug in the app');
  });
  flags.onChange(second);
  await vi.waitFor(() => expect(second).toHaveBeenCalled());
  expect(flags.isOn('sale', user)).toBe(true);
  log.mockRestore();
});
