import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import type { FlagSettings } from '../src/lib/api';

const project = {
  id: 'p1',
  name: 'Shop',
  environments: [
    { key: 'development', name: 'Development', sdk_key: 'dev' },
    { key: 'production', name: 'Production', sdk_key: 'prod' },
  ],
};

let production: FlagSettings;
let saves: unknown[];

/** A tiny stand-in for the server that follows the same version rule. */
function answer(method: string, url: string, body: string | undefined): [number, unknown] {
  if (url === '/api/auth/me') return [200, { email: 'a@b.c', is_demo: false, expires_at: null }];
  if (url === '/api/projects') return [200, [project]];
  if (method === 'PUT') {
    const { version, ...rest } = JSON.parse(body!) as FlagSettings;
    if (version !== production.version) return [409, { detail: 'Someone else changed this flag.' }];
    saves.push(rest);
    production = { ...rest, version: version + 1, updated_at: '' };
    return [200, production];
  }
  const development = { enabled: false, percentage: 100, rules: [], version: 1, updated_at: '' };
  const environments = { development, production };
  return [200, [{ key: 'sale', description: 'Winter sale', created_at: '', environments }]];
}

beforeEach(() => {
  production = { enabled: true, percentage: 25, rules: [], version: 1, updated_at: '' };
  saves = [];
  vi.stubGlobal('fetch', (url: string, init: { method: string; body?: string }) => {
    const [status, body] = answer(init.method, url, init.body);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(path: string) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const editor = '/projects/p1/production/flags/sale';
const setShare = async (share: number) =>
  fireEvent.change(await screen.findByLabelText('Share of users'), { target: { value: share } });

it('saves a rule and a new share', async () => {
  const user = open(editor);
  await setShare(40);
  await user.click(screen.getByRole('button', { name: 'Add rule' }));
  await user.type(screen.getByLabelText('Attribute'), 'city');
  await user.type(screen.getByLabelText('Value 1'), 'Berlin');
  await user.click(screen.getByRole('button', { name: 'Save to Production' }));
  await waitFor(() => expect(screen.queryByText('Discard changes')).toBeNull());
  expect(saves).toEqual([
    {
      enabled: true,
      percentage: 40,
      rules: [
        {
          conditions: [{ attribute: 'city', operator: 'is_one_of', values: ['Berlin'] }],
          percentage: 100,
        },
      ],
    },
  ]);
});

it('tests a user against unsaved changes', async () => {
  const user = open(editor);
  await setShare(0);
  expect(screen.getByRole('status', { name: 'Test result' }).textContent).toContain(
    'Does not get it',
  );
  await user.click(screen.getByRole('button', { name: 'Add rule' }));
  await user.type(screen.getByLabelText('Attribute'), 'city');
  await user.type(screen.getByLabelText('Value 1'), 'Berlin');
  expect(screen.getByRole('status', { name: 'Test result' }).textContent).toBe(
    'Gets the featureRule 1 matches.',
  );
  expect(saves).toEqual([]);
});

it('keeps your edits when someone else saved first, until you load their version', async () => {
  const user = open(editor);
  await setShare(40);
  production = { ...production, percentage: 70, version: 2 };
  await user.click(screen.getByRole('button', { name: 'Save to Production' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Someone else changed');
  expect(screen.getByLabelText<HTMLInputElement>('Share of users').value).toBe('40');
  expect(saves).toEqual([]);

  await user.click(screen.getByRole('button', { name: 'Load their version' }));
  expect(screen.getByLabelText<HTMLInputElement>('Share of users').value).toBe('70');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('switches a flag from the list without losing its other settings', async () => {
  const user = open('/projects/p1/production');
  await user.click(await screen.findByRole('switch', { name: 'sale in Production' }));
  await screen.findByText('Off for everyone');
  expect(saves).toEqual([{ enabled: false, percentage: 25, rules: [] }]);
});
