import type { AttributeValue, Condition, Operator, Rule } from '@flaghoist/sdk';
import type { Behaviour, HistoryEntry } from './api';

export const operatorLabels: Record<Operator, string> = {
  is_one_of: 'is',
  is_not_one_of: 'is not',
  starts_with: 'starts with',
  ends_with: 'ends with',
  contains: 'contains',
  greater_than: 'is more than',
  less_than: 'is less than',
};

/** One sentence that says who gets a feature. */
export function audience({ enabled, percentage, rules }: Behaviour): string {
  if (!enabled) return 'Off for everyone';
  const everyone =
    percentage === 100 ? 'everyone' : percentage === 0 ? null : `${percentage}% of users`;
  if (rules.length === 0)
    return everyone ? `On for ${everyone}` : 'On, but at 0%, so nobody gets it';
  const some =
    rules.length === 1 ? 'users who match a rule' : `users who match ${rules.length} rules`;
  if (!everyone) return `Only for ${some}`;
  return `${rules.length === 1 ? '1 rule' : `${rules.length} rules`} first, then ${everyone}`;
}

export function describeCondition({ attribute, operator, values }: Condition): string {
  return `${attribute} ${operatorLabels[operator]} ${values.join(' or ')}`;
}

export function describeRule(rule: Rule): string {
  return `${rule.conditions.map(describeCondition).join(' and ')}: ${rule.percentage}%`;
}

/** What a history entry changed, one sentence per change. */
export function describeEntry(entry: HistoryEntry, environmentName: string): string[] {
  switch (entry.action) {
    case 'project_created':
      return ['Created the project'];
    case 'flag_created':
      return ['Created the flag, switched off everywhere'];
    case 'flag_deleted':
      return ['Deleted the flag'];
    case 'sdk_key_replaced':
      return [`Replaced the SDK key for ${environmentName}`];
    case 'flag_changed':
      return changes(entry.before ?? {}, entry.after ?? {});
  }
}

function changes(before: Partial<Behaviour>, after: Partial<Behaviour>): string[] {
  const result: string[] = [];
  if (before.enabled !== after.enabled) result.push(after.enabled ? 'Switched on' : 'Switched off');
  if (before.percentage !== after.percentage) {
    result.push(`Rollout from ${before.percentage}% to ${after.percentage}%`);
  }
  const old = (before.rules ?? []).map(describeRule);
  const now = (after.rules ?? []).map(describeRule);
  if (JSON.stringify(old) !== JSON.stringify(now)) {
    const added = now.filter((rule) => !old.includes(rule));
    const removed = old.filter((rule) => !now.includes(rule));
    result.push(...added.map((rule) => `Added rule “${rule}”`));
    result.push(...removed.map((rule) => `Removed rule “${rule}”`));
    if (added.length + removed.length === 0) result.push('Changed the order of the rules');
  }
  return result.length > 0 ? result : ['Saved without changes'];
}

/** Turns lines like `city=Berlin` into attributes. Numbers and true/false become real values. */
export function parseAttributes(text: string): Record<string, AttributeValue> {
  const pairs: [string, AttributeValue][] = [];
  for (const line of text.split('\n')) {
    const split = line.indexOf('=');
    if (split < 1) continue;
    const value = line.slice(split + 1).trim();
    const isNumber = /^-?[0-9]+(\.[0-9]+)?$/.test(value);
    pairs.push([
      line.slice(0, split).trim(),
      value === 'true' || value === 'false' ? value === 'true' : isNumber ? Number(value) : value,
    ]);
  }
  return Object.fromEntries(pairs);
}
