import { useQuery, type QueryClient } from '@tanstack/react-query';
import { api, type Account } from './api';

export const useAccount = () => useQuery({ queryKey: ['me'], queryFn: api.me });

/** Changes who is logged in and forgets everything the previous account loaded. */
export function switchAccount(queries: QueryClient, account: Account | null): void {
  // Not queries.clear(): that would cut off pages that are watching the login right now.
  queries.setQueryData(['me'], account);
  queries.removeQueries({
    predicate: ({ queryKey }) => !['me', 'options'].includes(String(queryKey[0])),
  });
}
