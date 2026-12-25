import { FlagClient } from '@flaghoist/sdk';
import { useEffect, useReducer, useState } from 'react';

/** Connects to Flaghoist and re-renders whenever a flag changes. */
export function useFlagClient(sdkKey: string): FlagClient | null {
  const [client, setClient] = useState<FlagClient | null>(null);
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const next = new FlagClient({ url: window.location.origin, sdkKey });
    next.onChange(rerender);
    setClient(next);
    return () => next.close();
  }, [sdkKey]);
  return client;
}
