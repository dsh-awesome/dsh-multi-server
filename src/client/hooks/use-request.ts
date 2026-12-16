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

export function useQuery<T>(command: Query | null, interval: number, retry = interval) {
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
    let timer: ReturnType<typeof setTimeout>;
    let current: AbortController | undefined;
    const load = async () => {
      if (document.hidden) return;
      const requestController = new AbortController();
      current = requestController;
      const started = Date.now();
      let delay = interval;
      try {
        const value = await request<T>(body, requestController.signal);
        if (!requestController.signal.aborted) {
          setData(value);
          setError(undefined);
        }
      } catch (e) {
        delay = retry;
        if (!requestController.signal.aborted) setError(errorCode(e));
      }
      if (!requestController.signal.aborted) timer = setTimeout(load, Math.max(1000, delay - (Date.now() - started)));
    };
    function update() {
      clearTimeout(timer);
      current?.abort();
      void load();
    }
    document.addEventListener('visibilitychange', update);
    void load();
    return () => {
      document.removeEventListener('visibilitychange', update);
      current?.abort();
      clearTimeout(timer);
    };
  }, [body, interval, retry, version]);
  return { data, error, refresh };
}
