import { useInfiniteQuery } from '@tanstack/react-query';
import { SignalFlag } from '../components/SignalFlag';
import { Problem } from '../components/ui';
import { api } from '../lib/api';
import { describeEntry } from '../lib/describe';
import { useProject } from './ProjectLayout';

export function History() {
  const { project } = useProject();
  const history = useInfiniteQuery({
    queryKey: ['history', project.id],
    queryFn: ({ pageParam }) => api.history(project.id, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page.next_before ?? undefined,
  });
  const names = new Map(project.environments.map((item) => [item.key, item.name]));
  if (history.error) return <Problem error={history.error} />;
  if (!history.data) return null;

  return (
    <>
      <div className="title">
        <h1>History</h1>
      </div>
      <p>Every change in this project, in both environments, newest first.</p>
      <ol className="history">
        {history.data.pages
          .flatMap((page) => page.entries)
          .map((entry) => {
            const environment = names.get(entry.environment_key ?? '') ?? '';
            return (
              <li key={entry.id}>
                <span className="history-flag">
                  {entry.flag_key && <SignalFlag flagKey={entry.flag_key} raised />}
                </span>
                <div>
                  <p>
                    <code>{entry.flag_key ?? project.name}</code>
                    {entry.action === 'flag_changed' && ` in ${environment}`}
                  </p>
                  {describeEntry(entry, environment).map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
                <div className="history-who">
                  <p>{entry.actor}</p>
                  <time dateTime={entry.created_at}>
                    {new Date(entry.created_at).toLocaleString()}
                  </time>
                </div>
              </li>
            );
          })}
      </ol>
      {history.hasNextPage && (
        <button
          type="button"
          className="quiet"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          Show older changes
        </button>
      )}
    </>
  );
}
