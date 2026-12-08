import express from "express";
import request from "supertest";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { prepareDatabase } from "../support/database.js";
import {
  query,
  closeDatabase,
  acquireDatabaseClient,
  withTransaction,
} from "../../src/db.js";
import { authRouter } from "../../src/modules/auth/http/auth-router.js";
import { requireAuth } from "../../src/middleware/auth.js";
import { listsRouter } from "../../src/routes/lists.js";
import { salesRouter } from "../../src/modules/sales/http/sales-router.js";
import { customerPaymentsRouter } from "../../src/modules/customer-payments/http/customer-payments-router.js";
import { paymentHistoryRouter } from "../../src/modules/customer-payments/http/payment-history-router.js";
import { errorHandler } from "../../src/middleware/error-handler.js";

const app = express();
app.use(express.json());
app.use("/auth", authRouter);
app.use(requireAuth);
app.use("/lists", listsRouter);
app.use("/sales", salesRouter);
app.use("/customers", customerPaymentsRouter);
app.use("/payments", paymentHistoryRouter);
app.use(errorHandler);
const users = [randomUUID(), randomUUID(), randomUUID()],
  restrictedRole = randomUUID(),
  product = randomUUID();
const customers: string[] = [],
  cookies: string[] = [];
const get = (
  resource: string,
  filters: Record<string, unknown>,
  cookie = cookies[1],
) =>
  request(app).get(`/lists/${resource}`).set("Cookie", cookie).query(filters);
beforeAll(async () => {
  await prepareDatabase();
  const role = (await query("select id from app_role where name='admin'"))
    .rows[0].id;
  await query(
    "insert into app_role(id,name,permissions) values($1,$2,'[\"catalog:read\"]')",
    [restrictedRole, `history-${restrictedRole}`],
  );
  const password = "Synthetic_history_2026",
    hash = await bcrypt.hash(password, 8);
  for (const [index, id] of users.entries()) {
    await query(
      "insert into app_user(id,email,password_hash,full_name,role_id) values($1,$2,$3,'History operator',$4)",
      [id, `${id}@example.test`, hash, index === 2 ? restrictedRole : role],
    );
    const login = await request(app)
      .post("/auth/login")
      .send({ email: `${id}@example.test`, password });
    expect(login.status).toBe(200);
    cookies.push(
      (login.headers["set-cookie"] as unknown as string[])[0].split(";")[0],
    );
  }
  await query(
    "insert into product(id,name,price_cash,price_base) values($1,'Synthetic history',100,100)",
    [product],
  );
});
afterAll(async () => {
  await query("delete from audit_log where user_id=any($1::uuid[])", [users]);
  await query(
    "delete from customer_payment where customer_id=any($1::uuid[])",
    [customers],
  );
  await query("delete from sale where customer_id=any($1::uuid[])", [
    customers,
  ]);
  await query("delete from customer where id=any($1::uuid[])", [customers]);
  await query("delete from product where id=$1", [product]);
  const linked = (
    await query(
      "select seller_id from user_seller where user_id=any($1::uuid[])",
      [users],
    )
  ).rows.map((row) => row.seller_id);
  await query("delete from app_user where id=any($1::uuid[])", [users]);
  await query("delete from seller where id=any($1::uuid[])", [linked]);
  await query("delete from app_role where id=$1", [restrictedRole]);
  await closeDatabase();
});
async function customer() {
  const id = randomUUID();
  customers.push(id);
  await query(
    "insert into customer(id,name,status) values($1,'History customer','active')",
    [id],
  );
  return id;
}
async function sale(
  customerId: string,
  instant = "2026-10-20T12:00:00.123456Z",
  source = "history-test",
) {
  const id = randomUUID();
  await query(
    "insert into sale(id,customer_id,emission_date,paid_at,source,total,subtotal,amount_paid,payment_method) values($1,$2,'2026-10-20',$3,$4,100,100,0,'credit')",
    [id, customerId, instant, source],
  );
  return id;
}
async function payment(
  customerId: string,
  instant = "2026-10-20T12:00:00.123456Z",
  source = "manual",
) {
  const id = randomUUID();
  await query(
    "insert into customer_payment(id,customer_id,payment_date,created_at,amount,method,source,received_by) values($1,$2,'2026-10-20',$3,1,'cash',$4,$5)",
    [id, customerId, instant, source, users[0]],
  );
  return id;
}

describe("chronological histories, committed snapshots and independent cookie sessions", () => {
  it.each(["sales", "payments", "customer-sales", "customer-payments"])(
    "sorts %s by the full issue instant then UUID across pages and filters",
    async (resource) => {
      const id = await customer(),
        insert = resource.includes("sales") ? sale : payment;
      const oldest = await insert(id, "2026-10-20T12:00:00.123455Z");
      const ties = [await insert(id), await insert(id)].sort().reverse();
      const expected = [...ties, oldest];
      const pages = await Promise.all(
        [1, 2, 3].map((page) =>
          get(resource, { customer_id: id, page, pageSize: 1 }),
        ),
      );
      pages.forEach((response) =>
        expect(response.status, JSON.stringify(response.body)).toBe(200),
      );
      expect(
        pages.flatMap((response) =>
          response.body.items.map((row: { id: string }) => row.id),
        ),
      ).toEqual(expected);
      expect(pages[0].body.items[0].issued_at).toContain(".123456");
      expect(pages[0].body.timeZone).toBeTruthy();
      if (resource === "customer-payments") {
        const ascending = await get(resource, { customer_id: id, sort: "asc" });
        expect(
          ascending.body.items.map((row: { id: string }) => row.id),
        ).toEqual([...expected].reverse());
      }
    },
  );
  it("keeps legacy and backdated times unknown, and never reorders a cancellation by update time", async () => {
    const id = await customer(),
      native = await sale(id),
      legacy = await sale(id, undefined, "VENDAS");
    const backdated = await sale(id, "2026-10-21T10:00:00Z");
    const legacyPayment = await payment(id, undefined, "legacy"),
      backdatedPayment = await payment(id, "2026-10-21T10:00:00Z");
    await query(
      "update sale set status='cancelled',cancelled_at=now() where id=$1",
      [native],
    );
    const sales = await get("sales", { customer_id: id });
    expect(sales.body.items[0].id).toBe(native);
    for (const row of sales.body.items.filter(
      (row: { id: string }) => row.id === legacy || row.id === backdated,
    ))
      expect(row.issued_at).toBeNull();
    const payments = await get("payments", { customer_id: id });
    expect(
      payments.body.items
        .filter(
          (row: { id: string }) =>
            row.id === legacyPayment || row.id === backdatedPayment,
        )
        .every((row: { issued_at: string | null }) => row.issued_at === null),
    ).toBe(true);
  });
  it.each(["sales", "payments"])(
    "preserves %s page membership after recent and backdated concurrent insertions",
    async (resource) => {
      const id = await customer(),
        insert = resource === "sales" ? sale : payment;
      for (let index = 0; index < 5; index++) await insert(id);
      const first = await get(resource, { customer_id: id, pageSize: 2 });
      const before = await get(resource, {
        customer_id: id,
        page: 2,
        pageSize: 2,
        historySnapshot: first.body.historySnapshot,
      });
      await Promise.all([
        insert(id, "2026-10-20T18:00:00Z"),
        insert(id, "2026-10-20T08:00:00Z"),
      ]);
      const after = await get(resource, {
        customer_id: id,
        page: 2,
        pageSize: 2,
        historySnapshot: first.body.historySnapshot,
      });
      expect(after.body.items).toEqual(before.body.items);
      expect(after.body.pagination.totalItems).toBe(5);
      expect(after.body.pendingItems).toBe(2);
      expect(
        (await get(resource, { customer_id: id })).body.pagination.totalItems,
      ).toBe(7);
    },
  );
  it("excludes transactions still in progress at the snapshot even when they commit later, and ignores rollbacks", async () => {
    const id = await customer();
    await payment(id);
    const connection = await acquireDatabaseClient();
    try {
      await connection.query("begin");
      await connection.query(
        "insert into customer_payment(customer_id,amount,method) values($1,1,'cash')",
        [id],
      );
      const first = await get("payments", { customer_id: id });
      expect(first.body.items).toHaveLength(1);
      await connection.query("commit");
      const frozen = await get("payments", {
        customer_id: id,
        historySnapshot: first.body.historySnapshot,
      });
      expect(frozen.body.items).toHaveLength(1);
      expect(frozen.body.pendingItems).toBe(1);
      await connection.query("begin");
      await connection.query(
        "insert into customer_payment(customer_id,amount,method) values($1,1,'cash')",
        [id],
      );
      await connection.query("rollback");
      expect(
        (await get("payments", { customer_id: id })).body.items,
      ).toHaveLength(2);
    } finally {
      await connection.query("rollback");
      connection.release();
    }
  });
  it("reflects real sales, payments, reversals and cancellations from a second authenticated session", async () => {
    const id = await customer();
    expect((await get("sales", { customer_id: id })).body.items).toHaveLength(
      0,
    );
    const created = await request(app)
      .post("/sales")
      .set("Cookie", cookies[0])
      .send({
        customer_id: id,
        payment_method: "credit",
        amount_paid: 0,
        items: [{ product_id: product, quantity: 1 }],
      });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect((await get("sales", { customer_id: id })).body.items[0].id).toBe(
      created.body.id,
    );
    const payments = await Promise.all(
      cookies
        .slice(0, 2)
        .map((cookie) =>
          request(app)
            .post(`/customers/${id}/payments`)
            .set("Cookie", cookie)
            .send({ amount: 10, method: "cash" }),
        ),
    );
    payments.forEach((response) =>
      expect(response.status, JSON.stringify(response.body)).toBe(201),
    );
    const history = await get("payments", { customer_id: id });
    expect(history.body.items).toHaveLength(2);
    expect(
      new Set(history.body.items.map((row: { id: string }) => row.id)).size,
    ).toBe(2);
    for (const receipt of payments)
      expect(
        (
          await request(app)
            .post(`/payments/${receipt.body.payment.id}/cancel`)
            .set("Cookie", cookies[0])
            .send({ reason: "Synthetic reversal" })
        ).status,
      ).toBe(200);
    const reversed = await get("payments", { customer_id: id });
    expect(
      reversed.body.items.every((row: { cancelled_at: string }) =>
        Boolean(row.cancelled_at),
      ),
    ).toBe(true);
    expect(
      (await get("customer-payments", { customer_id: id })).body.items,
    ).toHaveLength(0);
    expect(
      (
        await request(app)
          .post(`/sales/${created.body.id}/cancel`)
          .set("Cookie", cookies[0])
          .send({ reason: "Synthetic cancellation" })
      ).status,
    ).toBe(200);
    expect((await get("sales", { customer_id: id })).body.items[0].status).toBe(
      "cancelled",
    );
  });
  it("applies date, receiver, customer and method filters to pending counts and hides restricted timeline entries", async () => {
    const id = await customer(),
      other = await customer();
    await sale(id);
    await payment(id);
    const first = await get("customer-payments", {
      customer_id: id,
      method: "cash",
    });
    await payment(other);
    await query(
      "insert into customer_payment(customer_id,amount,method,payment_date) values($1,1,'card','2026-10-20')",
      [id],
    );
    const filtered = await get("customer-payments", {
      customer_id: id,
      method: "cash",
      historySnapshot: first.body.historySnapshot,
    });
    expect(filtered.body.items).toHaveLength(1);
    expect(filtered.body.pendingItems).toBe(0);
    expect(
      (
        await get("payments", {
          customer_id: id,
          received_by: users[1],
          from: "2026-10-20",
          to: "2026-10-20",
        })
      ).body.items,
    ).toHaveLength(0);
    const restricted = await get(
      "customer-activity",
      { customer_id: id },
      cookies[2],
    );
    expect(restricted.status).toBe(200);
    expect(
      restricted.body.items.every(
        (row: { kind: string }) => row.kind === "payment",
      ),
    ).toBe(true);
    await sale(id);
    const hiddenPending = await get(
      "customer-activity",
      { customer_id: id, historySnapshot: restricted.body.historySnapshot },
      cookies[2],
    );
    expect(hiddenPending.body.pendingItems).toBe(0);
    expect((await get("sales", { customer_id: id }, cookies[2])).status).toBe(
      403,
    );
    await query("update app_role set permissions='[]' where id=$1", [
      restrictedRole,
    ]);
    expect(
      (
        await get(
          "payments",
          { customer_id: id, historySnapshot: first.body.historySnapshot },
          cookies[2],
        )
      ).status,
    ).toBe(403);
    await query(
      "update app_role set permissions='[\"catalog:read\"]' where id=$1",
      [restrictedRole],
    );
  });
  it("orders the combined timeline before paging by issue time and a deterministic cross-table tie", async () => {
    const id = await customer();
    const older = await sale(id, "2026-10-20T12:00:00.123455Z");
    const recentPayment = await payment(id),
      recentSale = await sale(id);
    const timeline = await get("customer-activity", {
      customer_id: id,
      pageSize: 1,
    });
    expect(timeline.status).toBe(200);
    expect(timeline.body.items[0].id).toBe(recentSale);
    const second = await get("customer-activity", {
      customer_id: id,
      page: 2,
      pageSize: 1,
      historySnapshot: timeline.body.historySnapshot,
    });
    expect(second.body.items[0].id).toBe(recentPayment);
    const third = await get("customer-activity", {
      customer_id: id,
      page: 3,
      pageSize: 1,
      historySnapshot: timeline.body.historySnapshot,
    });
    expect(third.body.items[0].id).toBe(older);
    expect(third.body.items[0]).not.toHaveProperty("history_xid");
  });
  it.each(["garbage", "20:10:", "1:3:2,2", "1:3:4", "1:18446744073709551616:"])(
    "rejects invalid snapshot %s before querying financial data",
    async (historySnapshot) => {
      expect((await get("payments", { historySnapshot })).status).toBe(400);
    },
  );
  it("handles a burst of 2,000 matching records with bounded, deterministic pages", async () => {
    const id = await customer();
    await query(
      "insert into customer_payment(customer_id,payment_date,created_at,amount,method) select $1,'2026-10-20','2026-10-20T00:00:00Z'::timestamptz + n*interval '1 microsecond',1,'cash' from generate_series(1,2000) n",
      [id],
    );
    const response = await get("payments", {
      customer_id: id,
      page: 20,
      pageSize: 100,
    });
    expect(response.status).toBe(200);
    expect(response.body.items).toHaveLength(100);
    expect(response.body.pagination.totalItems).toBe(2000);
    expect(
      new Set(response.body.items.map((row: { id: string }) => row.id)).size,
    ).toBe(100);
  });
  it("migrates historical data idempotently without assigning times to legacy or backdated records", async () => {
    const migration = await readFile(
      new URL(
        "../../sql/migrations/20261208_001_history_sync.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await withTransaction(async (connection) => {
      await connection.query(
        "create temporary table sale(id uuid primary key default gen_random_uuid(),customer_id uuid,emission_date date,paid_at timestamptz,source text) on commit drop",
      );
      await connection.query(
        "create temporary table customer_payment(id uuid primary key default gen_random_uuid(),customer_id uuid,received_by uuid,payment_date date,created_at timestamptz,source text) on commit drop",
      );
      await connection.query(
        "insert into sale(emission_date,paid_at,source) values('2026-10-20','2026-10-20T12:00:00Z','VENDAS'),('2026-10-20','2026-10-21T12:00:00Z',null),('2026-10-20','2026-10-20T12:00:00.123456Z',null)",
      );
      await connection.query(
        "insert into customer_payment(payment_date,created_at,source) values('2026-10-20','2026-10-20T12:00:00Z','legacy'),('2026-10-20','2026-10-21T12:00:00Z','manual')",
      );
      await connection.query(migration);
      const before = await connection.query(
        "select id,issued_at::text,history_xid::text from sale order by id",
      );
      await connection.query(migration);
      expect(
        (
          await connection.query(
            "select id,issued_at::text,history_xid::text from sale order by id",
          )
        ).rows,
      ).toEqual(before.rows);
      expect(before.rows.filter((row) => row.issued_at === null)).toHaveLength(
        2,
      );
      expect(before.rows.find((row) => row.issued_at)?.issued_at).toContain(
        ".123456",
      );
      expect(
        (
          await connection.query("select issued_at from customer_payment")
        ).rows.every((row) => row.issued_at === null),
      ).toBe(true);
    });
  });
});
