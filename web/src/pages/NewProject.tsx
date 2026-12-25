import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Field, Problem } from '../components/ui';
import { api } from '../lib/api';

export function NewProject() {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => api.createProject(name),
    onSuccess: async (project) => {
      await queries.invalidateQueries({ queryKey: ['projects'] });
      await navigate(`/projects/${project.id}/development`);
    },
  });
  return (
    <div>
      <header className="topbar">
        <Link className="brand" to="/">
          Flaghoist
        </Link>
      </header>
      <main className="narrow">
        <h1>Create a project</h1>
        <p>
          A project holds the flags of one app. It starts with a development and a production side.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Project name">
            {(id) => (
              <input
                id={id}
                required
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <Problem error={create.error} />
          <button disabled={create.isPending}>Create project</button>
        </form>
      </main>
    </div>
  );
}
