export type Operator =
  | 'is_one_of'
  | 'is_not_one_of'
  | 'starts_with'
  | 'ends_with'
  | 'contains'
  | 'greater_than'
  | 'less_than';

export interface Condition {
  attribute: string;
  operator: Operator;
  values: string[];
}

export interface Rule {
  conditions: Condition[];
  percentage: number;
}

export interface FlagConfig {
  key: string;
  enabled: boolean;
  percentage: number;
  rules: Rule[];
}

export interface FlagSet {
  revision: number;
  flags: FlagConfig[];
}

export type AttributeValue = string | number | boolean;

export interface AppUser {
  /** Keep this the same between visits, or the user can fall in and out of a rollout. */
  id: string;
  attributes?: Record<string, AttributeValue>;
}

export interface Decision {
  on: boolean;
  /** `off`: switched off. `rule`: a targeting rule decided. `rollout`: the percentage decided. */
  reason: 'off' | 'rule' | 'rollout';
  rule_index: number | null;
}
