import { z } from "zod";
import type { PoolClient } from "pg";
import { query } from "../db.js";
import { badRequest } from "../errors.js";

const historySnapshotSchema = z
  .string()
  .max(10000)
  .regex(/^\d+:\d+:(\d+(,\d+)*)?$/)
  .refine((value) => {
    if (!/^\d+:\d+:(\d+(,\d+)*)?$/.test(value)) return false;
    const [lower, upper, active] = value.split(":");
    const min = BigInt(lower),
      max = BigInt(upper);
    const ids = active ? active.split(",").map(BigInt) : [];
    return (
      min >= 1n &&
      min <= max &&
      max < 18446744073709551615n &&
      ids.every(
        (id, index) => id >= min && id < max && (!index || id > ids[index - 1]),
      )
    );
  }, "invalid_history_snapshot");

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(2147483647).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sortBy: z.string().max(64).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  historySnapshot: historySnapshotSchema.optional(),
});

export type PageQuery = z.infer<typeof pageQuerySchema>;
export type Page<T> = {
  items: T[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  totals?: Record<string, number>;
  historySnapshot?: string;
  pendingItems?: number;
  timeZone?: string;
};

/** SQL fragments and sort expressions must be application constants, never request text.
 * Count and page share one statement snapshot. Clamp before OFFSET, including empty sets.
 * NOT MATERIALIZED lets PostgreSQL count without evaluating expensive row projections.
 */
export async function queryPage<T>(options: {
  sql: string;
  params?: unknown[];
  sorts: Record<string, string>;
  defaultSort: string;
  defaultOrder?: "asc" | "desc";
  tieBreaker?: string;
  tieBreakerOrder?: "asc" | "desc";
  input: PageQuery;
  aggregates?: Record<string, string>;
  itemExpression?: string;
  materialized?: boolean;
  client?: PoolClient;
  history?: boolean;
  historySnapshot?: string;
}): Promise<Page<T>> {
  const { input, sorts } = options;
  const sort = input.sortBy ?? options.defaultSort;
  if (!Object.hasOwn(sorts, sort)) throw badRequest("invalid_sort_field");
  const direction = input.sortOrder ?? options.defaultOrder ?? "asc";
  const order = `${sorts[sort]} ${direction} nulls last, ${options.tieBreaker ?? "id"} ${options.tieBreakerOrder ?? direction}`;
  const params = [...(options.params ?? []), input.page, input.pageSize];
  const pageParam = `$${params.length - 1}`;
  const sizeParam = `$${params.length}`;
  if (options.history) params.push(options.historySnapshot ?? null);
  const snapshotParam = `$${params.length}`;
  const aggregates = Object.entries(options.aggregates ?? {}).map(
    ([key, expression]) => `${expression} as "${key}"`,
  );
  const { rows } = await query<{
    items: T[];
    page: number;
    total_items: string;
    totals: Record<string, number>;
    history_snapshot?: string;
    pending_items?: string;
    time_zone: string;
  }>(
    `with ${
      options.history
        ? `all_source as not materialized (${options.sql}),
     captured as (select coalesce(${snapshotParam}::pg_snapshot,pg_current_snapshot()) as snapshot),
     source as not materialized (select * from all_source where pg_visible_in_snapshot(history_xid,(select snapshot from captured))),`
        : `source as ${options.materialized ? "materialized" : "not materialized"} (${options.sql}),`
    }
     totals as (select count(*) as total_items ${aggregates.length ? `,${aggregates.join(",")}` : ""} from source),
     meta as (select totals.*, least(${pageParam}::bigint,
       greatest(1,ceil(total_items::numeric/${sizeParam}::int)))::int as page from totals)
     select meta.total_items::text, meta.page, to_jsonb(meta)-'page'-'total_items' as totals, coalesce(paged.items,'[]'::jsonb) as items,
     current_setting('TimeZone') as time_zone
     ${
       options.history
         ? `,(select snapshot::text from captured) as history_snapshot,
       (select count(*)::text from all_source where not pg_visible_in_snapshot(history_xid,(select snapshot from captured))) as pending_items`
         : ""
     }
     from meta cross join lateral (
       select jsonb_agg(${options.itemExpression ?? "(to_jsonb(entry)-'history_xid')"} order by ${order}) as items from (
         select * from source order by ${order}
         limit ${sizeParam}::int offset ((meta.page::bigint-1)*${sizeParam}::int)
       ) entry
     ) paged`,
    params,
    options.client,
  );
  const row = rows[0];
  const totalItems = Number(row.total_items);
  return {
    items: row.items,
    ...(options.history
      ? {
          historySnapshot: row.history_snapshot,
          pendingItems: Number(row.pending_items),
          timeZone: row.time_zone,
        }
      : {}),
    ...(aggregates.length ? { totals: row.totals } : {}),
    pagination: {
      page: row.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / input.pageSize)),
    },
  };
}
