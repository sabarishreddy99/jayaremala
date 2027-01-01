"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useGVAuth } from "@/components/gradevitian/GVAuthProvider";
import { apiGetCalcState, apiPutCalcState } from "@/lib/gradevitian/auth";
import type { CalcForm } from "@/lib/gradevitian/calcInput";

/** What an update may carry: the form's shape, with any leaf still the raw string an <input> produced. */
export type RawForm<T> = T extends readonly (infer R)[] ? RawForm<R>[] : T extends object ? { [K in keyof T]: RawForm<T[K]> } : T | string;

/**
 * A useState-like hook that, for logged-in users, autosaves a calculator's field
 * values to their account and restores them on next visit (any device).
 *
 * - Starts from `form.empty()` (deterministic → no hydration mismatch in the static export).
 * - Every value goes through `form.parse`: each update the student types, and the
 *   saved payload loaded on mount. A payload of the wrong shape becomes the empty form.
 * - On mount, if signed in, loads the saved payload and applies it, unless the
 *   student has already edited the form while the load was in flight.
 * - On change, debounces and PUTs the latest payload. Saving is gated until the
 *   initial load completes so the empty default never clobbers stored values.
 * - Signed-out users get plain local state (nothing is persisted).
 */
export function usePersistentCalc<T>(calcType: string, form: CalcForm<T>) {
  const { token } = useGVAuth();
  const [state, setState] = useState<T>(form.empty);
  const loadedRef = useRef(false);
  const editedRef = useRef(false);

  const update = useCallback(
    (next: RawForm<T> | ((prev: T) => RawForm<T>)) => {
      editedRef.current = true;
      setState((prev) => form.parse(next instanceof Function ? next(prev) : next));
    },
    [form],
  );

  // Load saved state once we know the auth token.
  useEffect(() => {
    if (!token) {
      loadedRef.current = true;
      return;
    }
    loadedRef.current = false;
    editedRef.current = false;
    let cancelled = false;
    apiGetCalcState(token, calcType)
      .then((res) => {
        if (!cancelled && !editedRef.current && res.payload != null) setState(form.parse(res.payload));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) loadedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [token, calcType, form]);

  // Debounced autosave after the initial load has settled.
  useEffect(() => {
    if (!token || !loadedRef.current) return;
    const id = setTimeout(() => {
      void apiPutCalcState(token, calcType, state).catch(() => {});
    }, 600);
    return () => clearTimeout(id);
  }, [state, token, calcType]);

  return [state, update] as const;
}
