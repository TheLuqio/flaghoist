import { evaluate } from './evaluate.js';
import { readEvents } from './sse.js';
import type { AppUser, Decision, FlagConfig, FlagSet } from './types.js';

export type Status = 'connecting' | 'live' | 'retrying' | 'rejected' | 'closed';

export interface FlagClientOptions {
  /** Address of the Flaghoist server, for example `https://flags.example.com`. */
  url: string;
  sdkKey: string;
  /** Wait after the first failed connection. Doubles with every further failure. */
  retryMs?: number;
  maxRetryMs?: number;
  /** Reconnect if nothing arrives for this long. The server sends a heartbeat every 15 s. */
  silenceMs?: number;
  fetch?: typeof fetch;
}

class RejectedKey extends Error {}

/**
 * Keeps a copy of all flags and answers from memory.
 *
 * Checking a flag never waits for the network and never throws. If the server can't be reached,
 * the last known flags stay in use. Before the first answer, `isOn` returns your fallback.
 */
export class FlagClient {
  status: Status = 'connecting';

  private flags: Map<string, FlagConfig> | null = null;
  private etag: string | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly closing = new AbortController();
  private readonly firstAnswer: Promise<void>;
  private gotFirstAnswer!: () => void;
  private readonly options: Required<FlagClientOptions>;

  constructor(options: FlagClientOptions) {
    this.options = {
      retryMs: 1_000,
      maxRetryMs: 30_000,
      silenceMs: 45_000,
      fetch: (...args) => globalThis.fetch(...args),
      ...options,
      url: options.url.replace(/\/+$/, ''),
    };
    this.firstAnswer = new Promise((resolve) => (this.gotFirstAnswer = resolve));
    void this.run();
  }

  /** Waits for the first flags, but never longer than `timeoutMs`. True if they arrived. */
  async ready(timeoutMs = 2_000): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => (timer = setTimeout(resolve, timeoutMs)));
    await Promise.race([this.firstAnswer, timeout]);
    clearTimeout(timer);
    return this.flags !== null;
  }

  isOn(flagKey: string, user: AppUser, fallback = false): boolean {
    return this.decide(flagKey, user)?.on ?? fallback;
  }

  /** Like `isOn`, with the reason. Null if the flag is unknown or nothing has loaded yet. */
  decide(flagKey: string, user: AppUser): Decision | null {
    const flag = this.flags?.get(flagKey);
    return flag ? evaluate(flag, user) : null;
  }

  /** Runs `listener` when flags or the status change. Returns a function that stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.closing.abort();
    this.setStatus('closed');
    this.listeners.clear();
    this.gotFirstAnswer();
  }

  private async run(): Promise<void> {
    let failures = 0;
    while (!this.closing.signal.aborted) {
      try {
        await this.follow(() => (failures = 0));
        // The server ended the stream, for example during a new release. Connect again.
      } catch (error) {
        if (this.closing.signal.aborted) return;
        if (error instanceof RejectedKey) return this.reject();
      }
      if (this.closing.signal.aborted) return;
      this.setStatus('retrying');
      try {
        // Some networks block streams. A plain request keeps the flags fresh even then.
        await this.poll();
      } catch (error) {
        if (error instanceof RejectedKey) return this.reject();
      }
      await this.pause(failures++);
    }
  }

  private async follow(onConnected: () => void): Promise<void> {
    const attempt = new AbortController();
    const signal = AbortSignal.any([attempt.signal, this.closing.signal]);
    let silence: ReturnType<typeof setTimeout> | undefined;
    const expectMore = () => {
      clearTimeout(silence);
      silence = setTimeout(() => attempt.abort(), this.options.silenceMs);
    };
    expectMore();
    try {
      const response = await this.request('/sdk/v1/stream', {}, signal);
      for await (const { event, data } of readEvents(response.body!, expectMore)) {
        if (event !== 'flags') continue;
        this.setFlags(JSON.parse(data) as FlagSet, 'live');
        onConnected();
      }
    } finally {
      clearTimeout(silence);
    }
  }

  private async poll(): Promise<void> {
    const signal = AbortSignal.any([AbortSignal.timeout(10_000), this.closing.signal]);
    const headers: Record<string, string> = this.etag ? { 'If-None-Match': this.etag } : {};
    const response = await this.request('/sdk/v1/flags', headers, signal);
    if (response.status !== 304) {
      this.setFlags((await response.json()) as FlagSet, this.status);
    }
  }

  private async request(
    path: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<Response> {
    const response = await this.options.fetch(this.options.url + path, {
      headers: { ...headers, Authorization: `Bearer ${this.options.sdkKey}` },
      signal,
      cache: 'no-store',
      credentials: 'omit',
    });
    if (response.status === 401) throw new RejectedKey();
    if (!response.ok && response.status !== 304) throw new Error(`Server said ${response.status}`);
    return response;
  }

  private pause(failures: number): Promise<void> {
    const { retryMs, maxRetryMs } = this.options;
    const longest = Math.min(maxRetryMs, retryMs * 2 ** failures);
    // The random part keeps thousands of apps from reconnecting in the same second.
    const wait = longest / 2 + (Math.random() * longest) / 2;
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.closing.signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, wait);
      this.closing.signal.addEventListener('abort', done);
    });
  }

  private setFlags(set: FlagSet, status: Status): void {
    // Both change before anyone is told, so listeners never see a mix of old and new.
    this.status = status;
    this.flags = new Map(set.flags.map((flag) => [flag.key, flag]));
    this.etag = `W/"${set.revision}"`;
    this.gotFirstAnswer();
    this.notify();
  }

  /** Trying a wrong key again won't help, so the client gives up and keeps what it has. */
  private reject(): void {
    this.setStatus('rejected');
    this.gotFirstAnswer();
  }

  private setStatus(status: Status): void {
    if (this.status === status) return;
    this.status = status;
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('A flag listener failed', error);
      }
    }
  }
}
