import type { Condition, Operator, Rule } from '@flaghoist/sdk';
import { operatorLabels } from '../lib/describe';

const newCondition = (): Condition => ({ attribute: '', operator: 'is_one_of', values: [''] });

const replace = <T,>(items: T[], index: number, item: T) => items.with(index, item);
const without = <T,>(items: T[], index: number) => items.toSpliced(index, 1);

export function RuleEditor(props: { rules: Rule[]; onChange: (rules: Rule[]) => void }) {
  const { rules, onChange } = props;
  return (
    <section className="panel">
      <h2>Rules</h2>
      <p>
        Checked from top to bottom. The first rule that matches a user decides, and the rest are
        skipped.
      </p>
      <ol className="rules">
        {rules.map((rule, index) => (
          <li key={index}>
            <fieldset>
              <legend>Rule {index + 1}</legend>
              {rule.conditions.map((condition, position) => (
                <ConditionRow
                  key={position}
                  prefix={position === 0 ? 'If' : 'and'}
                  condition={condition}
                  onChange={(next) => {
                    const conditions = replace(rule.conditions, position, next);
                    onChange(replace(rules, index, { ...rule, conditions }));
                  }}
                  onRemove={
                    rule.conditions.length > 1
                      ? () => {
                          const conditions = without(rule.conditions, position);
                          onChange(replace(rules, index, { ...rule, conditions }));
                        }
                      : null
                  }
                />
              ))}
              <label className="rule-share">
                then switch on for
                <input
                  type="number"
                  min={0}
                  max={100}
                  required
                  value={Number.isNaN(rule.percentage) ? '' : rule.percentage}
                  onChange={(event) => {
                    const percentage = event.target.valueAsNumber;
                    onChange(replace(rules, index, { ...rule, percentage }));
                  }}
                />
                % of them
              </label>
              <div className="actions small">
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    const conditions = [...rule.conditions, newCondition()];
                    onChange(replace(rules, index, { ...rule, conditions }));
                  }}
                >
                  Add condition
                </button>
                {index > 0 && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => onChange(without(rules, index).toSpliced(index - 1, 0, rule))}
                  >
                    Move up
                  </button>
                )}
                <button
                  type="button"
                  className="quiet"
                  onClick={() => onChange(without(rules, index))}
                >
                  Remove rule
                </button>
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="quiet"
        onClick={() => onChange([...rules, { conditions: [newCondition()], percentage: 100 }])}
      >
        Add rule
      </button>
    </section>
  );
}

function ConditionRow(props: {
  prefix: string;
  condition: Condition;
  onChange: (condition: Condition) => void;
  onRemove: (() => void) | null;
}) {
  const { condition, onChange } = props;
  const isNumber = condition.operator === 'greater_than' || condition.operator === 'less_than';
  return (
    <div className="condition">
      <span>{props.prefix}</span>
      <input
        aria-label="Attribute"
        className="mono"
        required
        maxLength={40}
        pattern="[A-Za-z_][A-Za-z0-9_]*"
        title="Letters, numbers and underscores, like city. Use id for the user id."
        placeholder="city"
        value={condition.attribute}
        onChange={(event) => onChange({ ...condition, attribute: event.target.value })}
      />
      <select
        aria-label="Comparison"
        value={condition.operator}
        onChange={(event) => {
          const operator = event.target.value as Operator;
          const single = operator === 'greater_than' || operator === 'less_than';
          const values = single ? condition.values.slice(0, 1) : condition.values;
          onChange({ ...condition, operator, values });
        }}
      >
        {Object.entries(operatorLabels).map(([operator, label]) => (
          <option key={operator} value={operator}>
            {label}
          </option>
        ))}
      </select>
      <div className="values">
        {condition.values.map((value, index) => (
          <span key={index}>
            <input
              aria-label={`Value ${index + 1}`}
              className="mono"
              required
              maxLength={200}
              {...(isNumber ? { pattern: '-?[0-9]+(\\.[0-9]+)?', title: 'A number, like 10' } : {})}
              value={value}
              onChange={(event) =>
                onChange({
                  ...condition,
                  values: replace(condition.values, index, event.target.value),
                })
              }
            />
            {condition.values.length > 1 && (
              <button
                type="button"
                className="link"
                aria-label={`Remove value ${value}`}
                onClick={() => onChange({ ...condition, values: without(condition.values, index) })}
              >
                ×
              </button>
            )}
          </span>
        ))}
        {!isNumber && (
          <button
            type="button"
            className="link"
            onClick={() => onChange({ ...condition, values: [...condition.values, ''] })}
          >
            or…
          </button>
        )}
      </div>
      {props.onRemove && (
        <button type="button" className="link" onClick={props.onRemove}>
          Remove
        </button>
      )}
    </div>
  );
}
