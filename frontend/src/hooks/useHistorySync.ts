import { useEffect, useState, useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";
import type { Page } from "../services/lists";
import { ApiError } from "../api";

const configured = Number(import.meta.env.VITE_HISTORY_POLL_INTERVAL_MS);
export const HISTORY_POLL_INTERVAL =
  Number.isFinite(configured) && configured >= 10_000
    ? Math.min(configured, 30_000)
    : 15_000;
export type HistorySync = {
  status: "synced" | "refreshing" | "disconnected" | "reconnecting";
  pending: boolean;
  pendingItems: number;
  apply: () => void;
};
export function historyAccessDenied(error: unknown): boolean {
  return error instanceof ApiError && [401, 403].includes(error.status);
}

/** Keep a visible page while its navigation or controls are in use. Query cache
 * remains the server's latest response; only the presentation is deferred. */
export function useHistorySync<T>(options: {
  identity: string;
  response?: Page<T>;
  live: boolean;
  enabled: boolean;
  paused?: boolean;
  page: number;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  apply: () => void;
}) {
  const online = useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );
  const [accepted, setAccepted] = useState<{
    identity: string;
    response?: Page<T>;
  }>();
  const current =
    accepted?.identity === options.identity ? accepted.response : undefined;
  const denied = historyAccessDenied(options.error);
  const response = !options.live
    ? options.response
    : !options.enabled || denied
      ? undefined
      : (current ?? options.response);
  const changed = Boolean(
    current &&
    options.response &&
    JSON.stringify([current.items, current.summary, current.pagination]) !==
      JSON.stringify([
        options.response.items,
        options.response.summary,
        options.response.pagination,
      ]),
  );
  const [deferred, setDeferred] = useState(false);
  useEffect(() => {
    if (!options.live || !options.enabled || denied) {
      setAccepted(undefined);
      setDeferred(false);
      return;
    }
    if (!options.response) return;
    if (!current) {
      setAccepted({ identity: options.identity, response: options.response });
      setDeferred(false);
      return;
    }
    if (!changed) return;
    const sameRows =
      JSON.stringify(
        current.items.map((row) => (row as { id?: unknown }).id),
      ) ===
      JSON.stringify(
        options.response.items.map((row) => (row as { id?: unknown }).id),
      );
    const interacting =
      options.paused ||
      (options.page > 1 && !sameRows) ||
      window.scrollY > 160 ||
      Boolean(document.querySelector('[role="dialog"]')) ||
      Boolean(
        document.activeElement?.closest(
          'input,select,textarea,tbody button,tbody a,[role="combobox"]',
        ),
      );
    if (interacting || deferred) setDeferred(true);
    else
      setAccepted({ identity: options.identity, response: options.response });
  }, [
    options.live,
    options.enabled,
    options.identity,
    options.response,
    options.paused,
    options.page,
    current,
    changed,
    deferred,
    denied,
  ]);
  const sync: HistorySync | undefined =
    options.live && options.enabled && !denied
      ? {
          status: !online
            ? "disconnected"
            : options.isError
              ? "reconnecting"
              : options.isFetching
                ? "refreshing"
                : "synced",
          pending: changed || Boolean(options.response?.pendingItems),
          pendingItems: options.response?.pendingItems ?? 0,
          apply: () => {
            setAccepted(undefined);
            setDeferred(false);
            options.apply();
          },
        }
      : undefined;
  return { response, sync };
}
