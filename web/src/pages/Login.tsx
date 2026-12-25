import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Field, Problem } from '../components/ui';
import { switchAccount } from '../lib/account';
import { api } from '../lib/api';

export function Login() {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const options = useQuery({ queryKey: ['options'], queryFn: api.options });
  const [isNew, setIsNew] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const enter = useMutation({
    mutationFn: () => (isNew ? api.signUp(email, password) : api.logIn(email, password)),
    onSuccess: async (account) => {
      switchAccount(queries, account);
      await navigate('/');
    },
  });
  const action = isNew ? 'Create account' : 'Log in';

  return (
    <div>
      <header className="topbar">
        <Link className="brand" to="/">
          Flaghoist
        </Link>
      </header>
      <main className="narrow">
        <h1>{action}</h1>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            enter.mutate();
          }}
        >
          <Field label="Email">
            {(id) => (
              <input
                id={id}
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            )}
          </Field>
          <Field label="Password" {...(isNew ? { hint: 'At least 10 characters' } : {})}>
            {(id) => (
              <input
                id={id}
                type="password"
                autoComplete={isNew ? 'new-password' : 'current-password'}
                minLength={isNew ? 10 : undefined}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            )}
          </Field>
          <Problem error={enter.error} />
          <div className="actions">
            <button disabled={enter.isPending}>{action}</button>
            {options.data?.signup && (
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setIsNew(!isNew);
                  enter.reset();
                }}
              >
                {isNew ? 'I have an account' : 'I need an account'}
              </button>
            )}
          </div>
        </form>
      </main>
    </div>
  );
}
