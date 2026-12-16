import { useCallback, useEffect, useRef, useState } from 'react';

import type { Command, ErrorCode, Query } from '../../shared';
import { errorCode, request } from '../lib/request';

export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function run<T>(command: Command) {
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    setPending(true);
    setError(undefined);
    try {
      const result = await request<T>(JSON.stringify(command), current.signal);
      if (!current.signal.aborted) return result;
    } catch (e) {
      if (!current.signal.aborted) setError(errorCode(e));
    } finally {
      controller.current = null;
      if (!current.signal.aborted) setPending(false);
    }
  }
  return { run, pending, error };
}

export function useQuery<T>(command: Query | null, interval: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<ErrorCode>();
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  const body = command && JSON.stringify(command);

  useEffect(() => {
    setData(undefined);
    setError(undefined);
  }, [body]);

  useEffect(() => {
    if (!body) return;
    const current = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const value = await request<T>(body, current.signal);
        if (!current.signal.aborted) {
          setData(value);
          setError(undefined);
        }
      } catch (e) {
        if (!current.signal.aborted) setError(errorCode(e));
      }
      if (!current.signal.aborted) timer = setTimeout(load, interval);
    };
    void load();
    return () => {
      current.abort();
      clearTimeout(timer);
    };
  }, [body, interval, version]);
  return { data, error, refresh };
}
