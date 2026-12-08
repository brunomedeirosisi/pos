// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
  onlineManager,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useListQuery } from "./useListQuery";
import { HistorySyncStatus } from "../components/ui/HistorySyncStatus";
import { HistoryDate } from "../components/ui/HistoryDate";
import { ListPagination } from "../components/ui/Pagination";
import { mockListPages, pageFixture } from "../test/page-fixtures";
import type { ListFilters, Page } from "../services/lists";
import * as lists from "../services/lists";
import i18n from "../lib/i18n";
import { ApiError } from "../api";

type Row = { id: number; name: string };
let root: Root, host: HTMLDivElement, client: QueryClient;
let rows: Row[], calls: ListFilters[], error: Error | undefined;
function Probe({
  paused = false,
  enabled = true,
  search = "",
}: {
  paused?: boolean;
  enabled?: boolean;
  search?: string;
}) {
  const query = useListQuery<Row>({
    resource: "history-fixture",
    queryKey: ["history-fixture", search],
    filters: { search },
    live: true,
    paused,
    enabled,
  });
  return (
    <>
      <input aria-label="Interaction" defaultValue="draft" />
      <HistorySyncStatus sync={query.sync} />
      <ul>
        {query.data?.map((row) => (
          <li key={row.id}>{row.name}</li>
        ))}
      </ul>
      <ListPagination query={query} />
    </>
  );
}
async function flush(ms = 40) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
async function render(props: React.ComponentProps<typeof Probe> = {}) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe {...props} />
      </QueryClientProvider>,
    ),
  );
  await flush();
}
async function click(label: string) {
  await act(async () => {
    const button = Array.from(host.querySelectorAll("button")).find(
      (entry) =>
        entry.textContent === label ||
        entry.getAttribute("aria-label") === label,
    );
    expect(button).toBeDefined();
    button!.click();
  });
  await flush();
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  focusManager.setFocused(true);
  onlineManager.setOnline(true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  rows = Array.from({ length: 60 }, (_, id) => ({ id, name: `Row ${id}` }));
  calls = [];
  error = undefined;
  mockListPages(async (_resource, input) => {
    calls.push(input);
    if (error) throw error;
    const matching = rows.filter((row) =>
      row.name.includes(String(input.search ?? "")),
    );
    const page = Number(input.page),
      size = Number(input.pageSize);
    return {
      ...pageFixture(
        matching.slice((page - 1) * size, page * size),
        page,
        size,
        matching.length,
      ),
      historySnapshot: "10:20:",
      pendingItems: 0,
    };
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe.each(["pt-BR", "en"])("live histories in %s", (locale) => {
  beforeEach(async () => {
    await i18n.changeLanguage(locale);
  });
  it("polls another session's insert and cancellation without replacing unchanged DOM rows or duplicating records", async () => {
    await render();
    const stable = host.querySelectorAll("li")[1];
    rows = [{ id: 90, name: "Other session sale" }, ...rows];
    await flush(15_050);
    expect(host.querySelector("li")?.textContent).toBe("Other session sale");
    expect(host.querySelectorAll("li")[2]).toBe(stable);
    rows[0] = { id: 90, name: "Cancelled in another session" };
    await flush(15_050);
    await flush(15_050);
    expect(host.querySelectorAll("li")).toHaveLength(25);
    expect(host.textContent).toContain("Cancelled in another session");
    expect(host.textContent).toContain(i18n.t("historySync.synced"));
  });
  it("preserves later pages, uses the snapshot for navigation, and applies pending changes explicitly", async () => {
    await render();
    await click(i18n.t("pagination.next"));
    expect(calls.at(-1)).toMatchObject({ page: 2, historySnapshot: "10:20:" });
    const visible = host.querySelector("li")?.textContent;
    rows.unshift({ id: 90, name: "New payment" });
    await flush(15_050);
    expect(host.querySelector("li")?.textContent).toBe(visible);
    expect(host.textContent).toContain(i18n.t("historySync.updates"));
    await click(i18n.t("historySync.updates"));
    expect(calls.at(-1)?.page).toBe(1);
    expect(calls.at(-1)?.historySnapshot).toBeUndefined();
    expect(host.querySelector("li")?.textContent).toBe("New payment");
  });
  it.each(["modal", "input", "scroll"])(
    "defers changes during %s interaction and keeps drafts",
    async (interaction) => {
      await render({ paused: interaction === "modal" });
      if (interaction === "input") host.querySelector("input")!.focus();
      if (interaction === "scroll")
        Object.defineProperty(window, "scrollY", {
          configurable: true,
          value: 400,
        });
      rows.unshift({ id: 90, name: "Pending" });
      await flush(15_050);
      expect(host.querySelector("li")?.textContent).toBe("Row 0");
      expect(host.querySelector("input")?.value).toBe("draft");
      await render();
      if (interaction === "input") host.querySelector("input")!.blur();
      Object.defineProperty(window, "scrollY", {
        configurable: true,
        value: 0,
      });
      await flush(15_050);
      expect(host.querySelector("li")?.textContent).toBe("Row 0");
      await click(i18n.t("historySync.updates"));
      expect(host.querySelector("li")?.textContent).toBe("Pending");
    },
  );
  it("suspends hidden polling and revalidates on visibility, window focus and reconnection", async () => {
    await render();
    const initial = calls.length;
    await act(async () => {
      focusManager.setFocused(false);
    });
    await flush(60_050);
    expect(calls).toHaveLength(initial);
    rows[0] = { id: 0, name: "Updated while hidden" };
    await act(async () => {
      focusManager.setFocused(true);
    });
    await flush();
    expect(host.textContent).toContain("Updated while hidden");
    await act(async () => {
      onlineManager.setOnline(false);
    });
    await flush();
    expect(host.textContent).toContain(i18n.t("historySync.disconnected"));
    rows[0] = { id: 0, name: "Recovered" };
    await act(async () => {
      onlineManager.setOnline(true);
    });
    await flush();
    expect(host.textContent).toContain("Recovered");
    const count = calls.length;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await flush();
    expect(calls.length).toBe(count + 1);
  });
  it("keeps previous data on transient errors, recovers, and removes financial data when access is denied", async () => {
    await render();
    error = Error("offline");
    await flush(17_050);
    expect(host.textContent).toContain("Row 0");
    expect(host.textContent).toContain(i18n.t("historySync.reconnecting"));
    error = undefined;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await flush();
    expect(host.textContent).toContain(i18n.t("historySync.synced"));
    error = new ApiError(403, "forbidden");
    await flush(15_050);
    expect(host.querySelectorAll("li")).toHaveLength(0);
    const count = calls.length;
    await flush(120_050);
    expect(calls).toHaveLength(count);
    await render({ enabled: false });
    expect(
      host.querySelector('[aria-label="' + i18n.t("historySync.label") + '"]'),
    ).toBeNull();
  });
  it("isolates filters and aborts obsolete in-flight responses", async () => {
    await render();
    let resolve!: (page: Page<Row>) => void;
    let signal: AbortSignal | undefined;
    vi.mocked(lists.listPage).mockImplementationOnce(
      async <T,>(
        _resource: string,
        _input: ListFilters = {},
        requestSignal?: AbortSignal,
      ) => {
        signal = requestSignal;
        return new Promise<Page<T>>((complete) => {
          resolve = complete as typeof resolve;
        });
      },
    );
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await flush();
    await render({ search: "Row 4" });
    expect(signal?.aborted).toBe(true);
    await act(async () => resolve(pageFixture([{ id: 99, name: "Obsolete" }])));
    await flush();
    expect(host.textContent).not.toContain("Obsolete");
    expect(calls.at(-1)).toMatchObject({ search: "Row 4", page: 1 });
    expect(host.querySelectorAll("li")).toHaveLength(11);
  });
  it("renders known issue times with seconds in store timezone and identifies date-only history", async () => {
    await act(async () =>
      root.render(
        <>
          <HistoryDate
            date="2026-12-07"
            issuedAt="2026-12-08T01:02:03.123456Z"
            timeZone="America/Sao_Paulo"
          />
          <HistoryDate date="2018-11-04" />
        </>,
      ),
    );
    expect(host.textContent).toContain("07/12/2026 22:02:03");
    expect(host.textContent).toContain(
      `04/11/2018 (${i18n.t("historySync.unknownTime")})`,
    );
  });
  it("shares in-flight requests and polling between observers and stops after unmount", async () => {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
          <Probe />
        </QueryClientProvider>,
      ),
    );
    await flush();
    expect(calls).toHaveLength(1);
    await flush(15_050);
    expect(calls).toHaveLength(2);
    await act(async () => root.render(<p>Closed</p>));
    const count = calls.length;
    await flush(60_050);
    expect(calls).toHaveLength(count);
  });
});
