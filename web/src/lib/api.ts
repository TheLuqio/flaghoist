import type { FlagConfig, Rule } from '@flaghoist/sdk';

export interface Account {
  email: string | null;
  is_demo: boolean;
  expires_at: string | null;
}

export interface Environment {
  key: string;
  name: string;
  sdk_key: string;
}

export interface Project {
  id: string;
  name: string;
  environments: Environment[];
}

export type Behaviour = Pick<FlagConfig, 'enabled' | 'percentage' | 'rules'>;

export interface FlagSettings extends Behaviour {
  version: number;
  updated_at: string;
}

export interface Flag {
  key: string;
  description: string;
  created_at: string;
  environments: Record<string, FlagSettings>;
}

export interface HistoryEntry {
  id: number;
  actor: string;
  action: 'project_created' | 'flag_created' | 'flag_changed' | 'flag_deleted' | 'sdk_key_replaced';
  flag_key: string | null;
  environment_key: string | null;
  before: Partial<Behaviour> | null;
  after: Partial<Behaviour> | null;
  created_at: string;
}

export interface HistoryPage {
  entries: HistoryEntry[];
  next_before: number | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? null : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'The server can’t be reached. Check your connection and try again.');
  }
  if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T;
  const { detail } = (await response.json().catch(() => ({}))) as { detail?: unknown };
  throw new ApiError(response.status, errorText(detail));
}

function errorText(detail: unknown): string {
  if (typeof detail === 'string') return detail;
  // Validation problems come as a list. The first one is enough to act on.
  const first = Array.isArray(detail) ? (detail[0] as { msg?: string; loc?: unknown[] }) : null;
  if (!first?.msg) return 'Something went wrong on the server. Try again.';
  const text = first.msg.replace(/^Value error, /, '');
  return `Check “${String(first.loc?.at(-1))}”: ${text}.`;
}

const project = (id: string) => `/projects/${id}`;
const flag = (id: string, key: string) => `${project(id)}/flags/${encodeURIComponent(key)}`;

export const api = {
  options: () => call<{ signup: boolean; demo: boolean }>('GET', '/auth/options'),
  me: () =>
    call<Account>('GET', '/auth/me').catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }),
  logIn: (email: string, password: string) =>
    call<Account>('POST', '/auth/login', { email, password }),
  signUp: (email: string, password: string) =>
    call<Account>('POST', '/auth/register', { email, password }),
  startDemo: () => call<Account>('POST', '/auth/demo'),
  logOut: () => call<void>('POST', '/auth/logout'),

  projects: () => call<Project[]>('GET', '/projects'),
  createProject: (name: string) => call<Project>('POST', '/projects', { name }),
  flags: (id: string) => call<Flag[]>('GET', `${project(id)}/flags`),
  createFlag: (id: string, key: string, description: string) =>
    call<Flag>('POST', `${project(id)}/flags`, { key, description }),
  deleteFlag: (id: string, key: string) => call<void>('DELETE', flag(id, key)),
  saveFlag: (
    id: string,
    key: string,
    environment: string,
    behaviour: Behaviour & { version: number },
  ) => {
    const { enabled, percentage, rules, version } = behaviour;
    return call<FlagSettings>('PUT', `${flag(id, key)}/environments/${environment}`, {
      enabled,
      percentage,
      rules,
      version,
    });
  },
  replaceKey: (id: string, environment: string) =>
    call<Environment>('POST', `${project(id)}/environments/${environment}/sdk-key`),
  history: (id: string, before?: number) =>
    call<HistoryPage>('GET', `${project(id)}/history${before ? `?before=${before}` : ''}`),
};

export type { Rule };
