/**
 * Decides whether a flag is on for a user.
 *
 * The server has the same logic in server/flaghoist/evaluation.py. Both are tested against
 * spec/evaluation-cases.json, so a change to one without the other fails the build.
 */
import { murmur3 } from './murmur3.js';
import type { AppUser, AttributeValue, Condition, Decision, FlagConfig } from './types.js';

const BUCKETS = 10_000;
const NUMBER = /^-?[0-9]+(\.[0-9]+)?$/;

/** A number from 0 to 9999 that is always the same for this flag and user. */
export function bucket(flagKey: string, userId: string): number {
  return murmur3(`${flagKey}:${userId}`) % BUCKETS;
}

export function inRollout(flagKey: string, userId: string, percentage: number): boolean {
  return bucket(flagKey, userId) < (percentage * BUCKETS) / 100;
}

export function evaluate(flag: FlagConfig, user: AppUser): Decision {
  if (!flag.enabled) return { on: false, reason: 'off', rule_index: null };
  // The first matching rule decides, even if its own percentage leaves the user out.
  for (const [index, rule] of flag.rules.entries()) {
    if (rule.conditions.every((condition) => matches(condition, user))) {
      const on = inRollout(flag.key, user.id, rule.percentage);
      return { on, reason: 'rule', rule_index: index };
    }
  }
  const on = inRollout(flag.key, user.id, flag.percentage);
  return { on, reason: 'rollout', rule_index: null };
}

export function matches({ attribute, operator, values }: Condition, user: AppUser): boolean {
  const actual = attribute === 'id' ? user.id : read(user, attribute);
  // An unknown attribute never matches, not even "is not one of".
  if (actual === undefined || actual === null) return false;
  switch (operator) {
    case 'is_one_of':
      return values.some((value) => equals(actual, value));
    case 'is_not_one_of':
      return !values.some((value) => equals(actual, value));
    case 'starts_with':
      return typeof actual === 'string' && values.some((value) => actual.startsWith(value));
    case 'ends_with':
      return typeof actual === 'string' && values.some((value) => actual.endsWith(value));
    case 'contains':
      return typeof actual === 'string' && values.some((value) => actual.includes(value));
    case 'greater_than':
    case 'less_than': {
      const number = toNumber(actual);
      const limit = toNumber(values[0] ?? '');
      if (number === null || limit === null) return false;
      return operator === 'greater_than' ? number > limit : number < limit;
    }
    default:
      // A newer server may know operators that this version doesn't.
      return false;
  }
}

function read(user: AppUser, name: string): AttributeValue | undefined {
  // hasOwn, so that "constructor" and friends don't count as attributes.
  const attributes = user.attributes ?? {};
  return Object.hasOwn(attributes, name) ? attributes[name] : undefined;
}

function equals(actual: AttributeValue, value: string): boolean {
  return typeof actual === 'number' ? toNumber(value) === actual : String(actual) === value;
}

function toNumber(value: AttributeValue): number | null {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && NUMBER.test(value) ? Number(value) : null;
}
