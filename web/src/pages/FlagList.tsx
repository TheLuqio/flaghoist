import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { SignalFlag } from '../components/SignalFlag';
import { Field, Problem, Switch } from '../components/ui';
import { api, type Flag } from '../lib/api';
import { audience } from '../lib/describe';
import { useProject } from './ProjectLayout';

export function useFlags() {
  const { project } = useProject();
  return useQuery({ queryKey: ['flags', project.id], queryFn: () => api.flags(project.id) });
}

export function FlagList() {
  const { project, environment } = useProject();
  const queries = useQueryClient();
  const flags = useFlags();
  const [creating, setCreating] = useState(false);
  const flip = useMutation({
    mutationFn: ({ flag, enabled }: { flag: Flag; enabled: boolean }) =>
      api.saveFlag(project.id, flag.key, environment.key, {
        ...flag.environments[environment.key]!,
        enabled,
      }),
    // Also after an error: another person may have changed or deleted the flag.
    onSettled: () => queries.invalidateQueries({ queryKey: ['flags', project.id] }),
  });

  if (flags.error) return <Problem error={flags.error} />;
  if (!flags.data) return null;

  return (
    <>
      <div className="title">
        <h1>Flags</h1>
        <div className="actions">
          {project.name === 'Corner shop' && (
            <a className="button quiet" href={`/shop?key=${environment.sdk_key}`} target="_blank">
              Open the sample shop
            </a>
          )}
          <button type="button" onClick={() => setCreating(true)}>
            New flag
          </button>
        </div>
      </div>
      {creating && <NewFlag onCancel={() => setCreating(false)} />}
      <Problem error={flip.error} />
      {flags.data.length === 0 && !creating && (
        <p className="empty">
          No flags yet. Create one, put the new feature behind it, and switch it on when you are
          ready.
        </p>
      )}
      <ul className="hoist">
        {flags.data.map((flag) => {
          const settings = flag.environments[environment.key]!;
          // While saving, show the state the person asked for.
          const saving = flip.isPending && flip.variables.flag.key === flag.key;
          const enabled = saving ? flip.variables.enabled : settings.enabled;
          return (
            <li key={flag.key}>
              <SignalFlag flagKey={flag.key} raised={enabled} />
              <span className="hoist-text">
                <Link to={`flags/${flag.key}`}>
                  <code>{flag.key}</code>
                </Link>
                {flag.description && <span>{flag.description}</span>}
              </span>
              <span className="audience">{audience({ ...settings, enabled })}</span>
              <Switch
                on={enabled}
                label={`${flag.key} in ${environment.name}`}
                disabled={flip.isPending}
                onChange={(next) => flip.mutate({ flag, enabled: next })}
              />
            </li>
          );
        })}
      </ul>
    </>
  );
}

function NewFlag({ onCancel }: { onCancel: () => void }) {
  const { project } = useProject();
  const queries = useQueryClient();
  const navigate = useNavigate();
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const create = useMutation({
    mutationFn: () => api.createFlag(project.id, key, description),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ['flags', project.id] });
      await navigate(`flags/${key}`);
    },
  });
  return (
    <form
      className="panel new-flag"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <Field label="Key" hint="Used in your code. It can’t be changed later.">
        {(id) => (
          <input
            id={id}
            className="mono"
            autoFocus
            required
            maxLength={60}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            title="Small letters, numbers and single dashes, like new-checkout"
            placeholder="new-checkout"
            value={key}
            // Typing "New checkout" is fine, it becomes new-checkout.
            onChange={(event) => setKey(event.target.value.toLowerCase().replace(/[\s_]+/g, '-'))}
          />
        )}
      </Field>
      <Field label="What it does">
        {(id) => (
          <input
            id={id}
            maxLength={300}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        )}
      </Field>
      <Problem error={create.error} />
      <div className="actions">
        <button disabled={create.isPending}>Create flag</button>
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
