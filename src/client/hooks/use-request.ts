import { useCallback, useEffect, useRef, useState } from 'react';

import type { Command, Elevation, ErrorCode, Job, Maintenance, Query } from '../../shared';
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
  return { run, pending, error, clearError: () => setError(undefined) };
}

export type OnStarted = (intent: Maintenance, started: number) => void;

export function useMaintenance(id: string, refresh: OnStarted, close?: () => void) {
  const { run, pending, error } = useAction();
  async function submit(intent: Maintenance, elevation?: Elevation) {
    const job = await run<Job>({ action: 'manage', id, intent, elevation });
    if (!job) return;
    refresh(intent, job.started);
    close?.();
  }
  return { submit, pending, error };
}

export function useQuery<T>(command: Query | null, interval: number, retry = interval) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<ErrorCode>();
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  // Show a reply that a separate action already fetched, without requesting it again.
  const accept = useCallback((value: T) => {
    setData(value);
    setError(undefined);
  }, []);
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
      if (document.hidden && interval) return;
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
      if (delay && !requestController.signal.aborted)
        timer = setTimeout(load, Math.max(1000, delay - (Date.now() - started)));
    };
    function update() {
      clearTimeout(timer);
      current?.abort();
      void load();
    }
    // Editable settings load once. A visibility change must never replace a draft or its revision.
    if (interval) document.addEventListener('visibilitychange', update);
    else setError(undefined);
    void load();
    return () => {
      document.removeEventListener('visibilitychange', update);
      current?.abort();
      clearTimeout(timer);
    };
  }, [body, interval, retry, version]);
  return { data, error, refresh, accept };
}
