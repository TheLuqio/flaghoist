import { evaluate, inRollout, type Decision, type FlagConfig } from '@flaghoist/sdk';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { RuleEditor } from '../components/RuleEditor';
import { SignalFlag } from '../components/SignalFlag';
import { Confirm, Field, Problem, Switch } from '../components/ui';
import { api, ApiError, type Behaviour, type Flag, type FlagSettings } from '../lib/api';
import { audience, parseAttributes } from '../lib/describe';
import { useFlags } from './FlagList';
import { useProject } from './ProjectLayout';

export function EditFlag() {
  const { environment } = useProject();
  const { flagKey } = useParams();
  const flags = useFlags();
  if (flags.error) return <Problem error={flags.error} />;
  if (!flags.data) return null;
  const flag = flags.data.find((item) => item.key === flagKey);
  if (!flag) {
    return (
      <>
        <h1>Flag not found</h1>
        <p>It may have been deleted.</p>
      </>
    );
  }
  // The key gives each environment its own form, so unsaved edits never cross over.
  return <Editor key={environment.key} flag={flag} saved={flag.environments[environment.key]!} />;
}

const pick = ({ enabled, percentage, rules }: Behaviour): Behaviour => ({
  enabled,
  percentage,
  rules,
});

function Editor({ flag, saved }: { flag: Flag; saved: FlagSettings }) {
  const { project, environment } = useProject();
  const queries = useQueryClient();
  const navigate = useNavigate();
  // The version these edits started from. Someone else may save a newer one meanwhile.
  const [base, setBase] = useState(saved);
  const [draft, setDraft] = useState(() => pick(saved));
  const [deleting, setDeleting] = useState(false);
  const change = (part: Partial<Behaviour>) => setDraft({ ...draft, ...part });
  const changed = JSON.stringify(draft) !== JSON.stringify(pick(base));
  const refresh = () => queries.invalidateQueries({ queryKey: ['flags', project.id] });

  const startFrom = (settings: FlagSettings) => {
    setBase(settings);
    setDraft(pick(settings));
  };
  // Without own edits, simply follow what others save.
  if (saved.version > base.version && !changed) startFrom(saved);

  const save = useMutation({
    mutationFn: () =>
      api.saveFlag(project.id, flag.key, environment.key, { ...draft, version: base.version }),
    onSuccess: (settings) => {
      startFrom(settings);
      return refresh();
    },
    onError: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteFlag(project.id, flag.key),
    onSuccess: async () => {
      await navigate(`/projects/${project.id}/${environment.key}`);
      await refresh();
    },
  });
  const conflict = save.error instanceof ApiError && save.error.status === 409;

  return (
    <>
      <div className="title">
        <SignalFlag flagKey={flag.key} raised={draft.enabled} />
        <div>
          <h1 className="mono">{flag.key}</h1>
          {flag.description && <p>{flag.description}</p>}
        </div>
      </div>
      <form
        className="editor"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="editor-main">
          <section className="panel power">
            <div>
              <h2>{audience(draft)}</h2>
              <p>Switching off wins over every rule below.</p>
            </div>
            <Switch
              on={draft.enabled}
              label={`${flag.key} in ${environment.name}`}
              onChange={(enabled) => change({ enabled })}
            />
          </section>
          <RuleEditor rules={draft.rules} onChange={(rules) => change({ rules })} />
          <Rollout
            flagKey={flag.key}
            percentage={draft.percentage}
            hasRules={draft.rules.length > 0}
            onChange={(percentage) => change({ percentage })}
          />
        </div>
        <aside>
          <TestUser flag={{ key: flag.key, ...draft }} />
          <section className="panel">
            <h2>Use it in code</h2>
            <pre>{`if (flags.isOn('${flag.key}', user)) {\n  // new version\n}`}</pre>
            <p>
              <Link to={`/projects/${project.id}/${environment.key}/connect`}>
                How to connect an app
              </Link>
            </p>
          </section>
          <button type="button" className="danger quiet" onClick={() => setDeleting(true)}>
            Delete flag
          </button>
        </aside>
        {(changed || save.error) && (
          <div className="save-bar">
            <Problem error={save.error}>
              {conflict && (
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    startFrom(saved);
                    save.reset();
                  }}
                >
                  Load their version
                </button>
              )}
            </Problem>
            <div className="actions">
              <button disabled={save.isPending || !changed}>Save to {environment.name}</button>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  startFrom(saved);
                  save.reset();
                }}
              >
                Discard changes
              </button>
            </div>
          </div>
        )}
      </form>
      {deleting && (
        <Confirm
          title={`Delete ${flag.key}?`}
          text="It disappears from every environment. Apps that still ask for it get their fallback value, which is off by default."
          action="Delete flag"
          busy={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate()}
          onCancel={() => setDeleting(false)}
        />
      )}
    </>
  );
}

const crowd = Array.from({ length: 100 }, (_, index) => `sample-user-${index + 1}`);

function Rollout(props: {
  flagKey: string;
  percentage: number;
  hasRules: boolean;
  onChange: (percentage: number) => void;
}) {
  const included = crowd.map((user) => inRollout(props.flagKey, user, props.percentage));
  const count = included.filter(Boolean).length;
  return (
    <section className="panel">
      <h2>{props.hasRules ? 'Everyone else' : 'How many users get it'}</h2>
      <Field label="Share of users">
        {(id) => (
          <div className="percentage">
            <input
              id={id}
              type="range"
              min={0}
              max={100}
              value={props.percentage}
              aria-valuetext={`${props.percentage}%`}
              onChange={(event) => props.onChange(event.target.valueAsNumber)}
            />
            <output htmlFor={id}>{props.percentage}%</output>
          </div>
        )}
      </Field>
      <div className="crowd" role="img" aria-label={`${count} of 100 sample users get the feature`}>
        {included.map((on, index) => (
          <span key={index} className={on ? 'in' : undefined} />
        ))}
      </div>
      <p className="hint">
        100 made-up users, {count} of them in. Raising the share adds users and never swaps out the
        ones who already have the feature.
      </p>
    </section>
  );
}

function TestUser({ flag }: { flag: FlagConfig }) {
  const [id, setId] = useState('user-1');
  const [attributes, setAttributes] = useState('city=Berlin');
  const decision = evaluate(flag, { id, attributes: parseAttributes(attributes) });
  return (
    <section className="panel">
      <h2>Test a user</h2>
      <Field label="User id">
        {(field) => (
          <input
            id={field}
            className="mono"
            value={id}
            onChange={(event) => setId(event.target.value)}
          />
        )}
      </Field>
      <Field label="Attributes" hint="One per line, like city=Berlin">
        {(field) => (
          <textarea
            id={field}
            className="mono"
            rows={3}
            value={attributes}
            onChange={(event) => setAttributes(event.target.value)}
          />
        )}
      </Field>
      <p className={decision.on ? 'verdict on' : 'verdict'} role="status" aria-label="Test result">
        <b>{decision.on ? 'Gets the feature' : 'Does not get it'}</b>
        <span>{explain(decision)}</span>
      </p>
    </section>
  );
}

function explain({ on, reason, rule_index }: Decision): string {
  if (reason === 'off') return 'The flag is switched off.';
  if (reason === 'rollout') return `${on ? 'Inside' : 'Outside'} the share of users.`;
  const rule = `Rule ${rule_index! + 1} matches`;
  return on ? `${rule}.` : `${rule}, but the user is outside its share.`;
}
