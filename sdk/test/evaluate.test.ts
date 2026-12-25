import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bucket, evaluate, type AppUser, type Decision, type FlagConfig } from '../src/index.js';

interface Spec {
  buckets: { flag_key: string; user_id: string; bucket: number }[];
  cases: { name: string; flag: FlagConfig; user: AppUser; expected: Decision }[];
}

const file = new URL('../../spec/evaluation-cases.json', import.meta.url);
const spec = JSON.parse(readFileSync(file, 'utf8')) as Spec;

describe('shared cases', () => {
  it.each(spec.cases)('$name', ({ flag, user, expected }) => {
    expect(evaluate(flag, user)).toEqual(expected);
  });

  it.each(spec.buckets)('bucket for "$user_id"', ({ flag_key, user_id, bucket: expected }) => {
    expect(bucket(flag_key, user_id)).toBe(expected);
  });
});

it('ignores operators from a newer server', () => {
  const condition = { attribute: 'id', operator: 'sounds_like' as never, values: ['a'] };
  const rules = [{ conditions: [condition], percentage: 100 }];
  const flag = { key: 'a', enabled: true, percentage: 0, rules };
  expect(evaluate(flag, { id: 'a' }).on).toBe(false);
});
