import { describe, expect, it } from 'vitest';
import type { Behaviour, HistoryEntry } from '../src/lib/api';
import { audience, describeEntry, parseAttributes } from '../src/lib/describe';

const berlin = {
  conditions: [{ attribute: 'city', operator: 'is_one_of' as const, values: ['Berlin', 'Paris'] }],
  percentage: 100,
};
const on = (part: Partial<Behaviour> = {}): Behaviour => ({
  enabled: true,
  percentage: 100,
  rules: [],
  ...part,
});

describe('audience', () => {
  it.each([
    [on({ enabled: false, rules: [berlin] }), 'Off for everyone'],
    [on(), 'On for everyone'],
    [on({ percentage: 25 }), 'On for 25% of users'],
    [on({ percentage: 0 }), 'On, but at 0%, so nobody gets it'],
    [on({ percentage: 0, rules: [berlin] }), 'Only for users who match a rule'],
    [on({ percentage: 25, rules: [berlin, berlin] }), '2 rules first, then 25% of users'],
  ])('%j', (behaviour, text) => expect(audience(behaviour)).toBe(text));
});

describe('describeEntry', () => {
  const entry = (before: Behaviour, after: Behaviour) =>
    describeEntry({ action: 'flag_changed', before, after } as HistoryEntry, 'Production');

  it('lists every change', () => {
    expect(entry(on({ enabled: false }), on({ percentage: 50, rules: [berlin] }))).toEqual([
      'Switched on',
      'Rollout from 100% to 50%',
      'Added rule “city is Berlin or Paris: 100%”',
    ]);
  });

  it('notices a new order of rules', () => {
    const other = { ...berlin, percentage: 10 };
    expect(entry(on({ rules: [berlin, other] }), on({ rules: [other, berlin] }))).toEqual([
      'Changed the order of the rules',
    ]);
  });
});

it('reads attributes with their real types', () => {
  expect(parseAttributes('city = Berlin\nage=30\nbeta=true\n\nnote=a=b\nno value')).toEqual({
    city: 'Berlin',
    age: 30,
    beta: true,
    note: 'a=b',
  });
});
