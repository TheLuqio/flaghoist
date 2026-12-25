import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Confirm } from '../components/ui';
import { api } from '../lib/api';
import { useProject } from './ProjectLayout';

export function Connect() {
  const { project, environment } = useProject();
  const queries = useQueryClient();
  const [replacing, setReplacing] = useState(false);
  const [copied, setCopied] = useState('');
  const replace = useMutation({
    mutationFn: () => api.replaceKey(project.id, environment.key),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ['projects'] });
      setReplacing(false);
    },
  });
  const server = window.location.origin;

  return (
    <>
      <div className="title">
        <h1>Connect an app</h1>
      </div>
      <section className="panel">
        <h2>SDK key for {environment.name}</h2>
        <div className="sdk-key">
          <code>{environment.sdk_key}</code>
          <button
            type="button"
            onClick={() =>
              void navigator.clipboard
                .writeText(environment.sdk_key)
                .then(() => setCopied(environment.sdk_key))
            }
          >
            {copied === environment.sdk_key ? 'Copied' : 'Copy key'}
          </button>
          <button type="button" className="quiet" onClick={() => setReplacing(true)}>
            Replace key
          </button>
        </div>
        <p className="hint">
          This key can only read flags. In a browser app, visitors can find it and read your rules,
          so don’t put names or email addresses in them.
        </p>
      </section>
      <section className="panel">
        <h2>JavaScript and TypeScript</h2>
        <pre>{`import { FlagClient } from '@flaghoist/sdk';

const flags = new FlagClient({
  url: '${server}',
  sdkKey: '${environment.sdk_key}',
});
await flags.ready();

const user = { id: 'user-1', attributes: { city: 'Berlin' } };
if (flags.isOn('new-checkout', user)) {
  // show the new checkout
}`}</pre>
      </section>
      <section className="panel">
        <h2>Any other language</h2>
        <pre>{`curl ${server}/sdk/v1/evaluate \\
  -H 'Authorization: Bearer ${environment.sdk_key}' \\
  -H 'Content-Type: application/json' \\
  -d '{"user": {"id": "user-1", "attributes": {"city": "Berlin"}}}'`}</pre>
      </section>
      {replacing && (
        <Confirm
          title={`Replace the ${environment.name} key?`}
          text="Apps with the old key stop getting changes straight away, until you give them the new one."
          action="Replace key"
          busy={replace.isPending}
          error={replace.error}
          onConfirm={() => replace.mutate()}
          onCancel={() => setReplacing(false)}
        />
      )}
    </>
  );
}
