import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { SignalFlag } from '../components/SignalFlag';
import { ShopFront } from '../components/ShopFront';
import { Problem, Switch } from '../components/ui';
import { switchAccount } from '../lib/account';
import { api } from '../lib/api';

const samples = [
  { key: 'winter-sale', name: 'sale', text: 'Take 20% off every price' },
  { key: 'express-delivery', name: 'express', text: 'Offer next-day delivery' },
  { key: 'one-page-checkout', name: 'onePage', text: 'Put the checkout on one page' },
] as const;

export function Welcome() {
  const queries = useQueryClient();
  const options = useQuery({ queryKey: ['options'], queryFn: api.options });
  const demo = useMutation({
    mutationFn: api.startDemo,
    onSuccess: (account) => switchAccount(queries, account),
  });
  const [on, setOn] = useState({ sale: true, express: false, onePage: false });

  return (
    <div className="welcome">
      <header className="topbar">
        <span className="brand">Flaghoist</span>
        <Link to="/login">Log in</Link>
      </header>
      <main>
        <section className="welcome-text">
          <h1>Raise a flag, and the feature is live</h1>
          <p>
            Flaghoist switches parts of an app on and off while it is running. Start with 5% of your
            users, watch what happens, then go to everyone or back to nobody.
          </p>
          <div className="actions">
            {options.data?.demo !== false && (
              <button type="button" disabled={demo.isPending} onClick={() => demo.mutate()}>
                {demo.isPending ? 'Setting up your demo' : 'Try the live demo'}
              </button>
            )}
            <a className="button quiet" href="/docs">
              Read the API docs
            </a>
          </div>
          <p className="hint">
            No account needed. Your demo is private and deleted after 24 hours.
          </p>
          <Problem error={demo.error} />
        </section>
        <section className="welcome-demo" aria-label="Example">
          <ul className="hoist">
            {samples.map((sample) => (
              <li key={sample.key}>
                <SignalFlag flagKey={sample.key} raised={on[sample.name]} />
                <span className="hoist-text">
                  <code>{sample.key}</code>
                  <span>{sample.text}</span>
                </span>
                <Switch
                  on={on[sample.name]}
                  label={sample.key}
                  onChange={(value) => setOn({ ...on, [sample.name]: value })}
                />
              </li>
            ))}
          </ul>
          <ShopFront {...on} />
        </section>
      </main>
    </div>
  );
}
