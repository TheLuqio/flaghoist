import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
} from 'react-router';
import { Problem } from '../components/ui';
import { switchAccount, useAccount } from '../lib/account';
import { api, type Environment, type Project } from '../lib/api';

interface Context {
  project: Project;
  environment: Environment;
}

export const useProject = () => useOutletContext<Context>();

export function ProjectLayout() {
  const { projectId, environment: environmentKey } = useParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const account = useAccount();
  const projects = useQuery({ queryKey: ['projects'], queryFn: api.projects });
  const logOut = useMutation({
    mutationFn: api.logOut,
    onSuccess: async () => {
      switchAccount(queries, null);
      await navigate('/');
    },
  });

  if (projects.error) return <Problem error={projects.error} />;
  if (!projects.data) return null;
  const project = projects.data.find((item) => item.id === projectId);
  const environment = project?.environments.find((item) => item.key === environmentKey);
  if (!project || !environment) {
    return (
      <main className="narrow">
        <h1>Project not found</h1>
        <p>
          It may have been deleted, or it belongs to another account.{' '}
          <Link to="/">Go to your projects</Link>
        </p>
      </main>
    );
  }

  const home = `/projects/${project.id}/${environment.key}`;
  // Switching the environment keeps you on the same page.
  const here = pathname.slice(home.length);
  const expires = account.data?.expires_at;

  return (
    <div className={`environment-${environment.key}`}>
      <header className="topbar">
        <Link className="brand" to={home}>
          Flaghoist
        </Link>
        <select
          aria-label="Project"
          value={project.id}
          onChange={(event) =>
            void navigate(
              event.target.value === 'new'
                ? '/new-project'
                : `/projects/${event.target.value}/${environment.key}`,
            )
          }
        >
          {projects.data.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
          <option value="new">New project…</option>
        </select>
        <nav aria-label="Project pages">
          <NavLink
            to={home}
            end
            className={({ isActive }) => (isActive || here.startsWith('/flags') ? 'active' : '')}
          >
            Flags
          </NavLink>
          <NavLink to={`${home}/history`}>History</NavLink>
          <NavLink to={`${home}/connect`}>Connect an app</NavLink>
        </nav>
        <button type="button" className="link" onClick={() => logOut.mutate()}>
          {account.data?.is_demo ? 'Leave demo' : 'Log out'}
        </button>
      </header>
      <div className="environments">
        <nav aria-label="Environment">
          {project.environments.map((item) => (
            <Link
              key={item.key}
              to={`/projects/${project.id}/${item.key}${here}`}
              aria-current={item.key === environment.key ? 'true' : undefined}
            >
              {item.name}
            </Link>
          ))}
        </nav>
        <span>
          {environment.key === 'production'
            ? 'Changes here reach real users within a second.'
            : 'A safe place to try things. Real users are not affected.'}
          {expires && ` This demo is deleted ${new Date(expires).toLocaleString()}.`}
        </span>
      </div>
      <main>
        <Outlet context={{ project, environment } satisfies Context} />
      </main>
    </div>
  );
}
