import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { Problem } from './components/ui';
import { useAccount } from './lib/account';
import { api } from './lib/api';
import { Connect } from './pages/Connect';
import { EditFlag } from './pages/EditFlag';
import { FlagList } from './pages/FlagList';
import { History } from './pages/History';
import { Login } from './pages/Login';
import { NewProject } from './pages/NewProject';
import { ProjectLayout } from './pages/ProjectLayout';
import { Shop } from './pages/Shop';
import { Welcome } from './pages/Welcome';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/shop" element={<Shop />} />
      <Route path="/new-project" element={<LoggedIn page={<NewProject />} />} />
      <Route
        path="/projects/:projectId/:environment"
        element={<LoggedIn page={<ProjectLayout />} />}
      >
        <Route index element={<FlagList />} />
        <Route path="flags/:flagKey" element={<EditFlag />} />
        <Route path="history" element={<History />} />
        <Route path="connect" element={<Connect />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function LoggedIn({ page }: { page: ReactNode }) {
  const account = useAccount();
  if (account.isPending) return null;
  if (account.error) return <Problem error={account.error} />;
  return account.data ? page : <Navigate to="/login" replace />;
}

function Home() {
  const account = useAccount();
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: api.projects,
    enabled: Boolean(account.data),
  });
  if (account.isPending) return null;
  if (!account.data) return <Welcome />;
  if (projects.error) return <Problem error={projects.error} />;
  if (!projects.data) return null;
  const first = projects.data[0];
  return <Navigate to={first ? `/projects/${first.id}/production` : '/new-project'} replace />;
}

function NotFound() {
  return (
    <main className="narrow">
      <h1>This page doesn’t exist</h1>
      <p>
        <Link to="/">Go to your flags</Link>
      </p>
    </main>
  );
}
