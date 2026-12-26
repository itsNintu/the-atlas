import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { Store } from "../src/store.ts";

const insert = "INSERT INTO batch VALUES (?)";

function track(store: Store) {
  store.db.exec("CREATE TABLE batch(value INTEGER)");
  const query = store.db.query.bind(store.db);
  const calls: string[] = [];
  store.db.query = sql => {
    if (sql.startsWith("INSERT INTO batch")) calls.push(sql);
    return query(sql);
  };
  return calls;
}

test("batch writes rebind after query churn and savepoint rollback, then release on commit and rollback", () => {
  const store = new Store(":memory:");
  try {
    const calls = track(store);
    store.transaction(() => {
      store.run(insert, 1);
      for (let i = 0; i < 40; i++) store.one("SELECT " + i);
      expect(() => store.transaction(() => {
        store.run(insert, 2);
        throw new Error("discard nested");
      })).toThrow("discard nested");
      store.run(insert, 3);
    });
    expect(calls).toHaveLength(1);
    expect(() => store.transaction(() => {
      store.run(insert, 4);
      throw new Error("discard outer");
    })).toThrow("discard outer");
    store.run(insert, 5);
    expect(calls).toHaveLength(3);
    expect(store.all("SELECT value FROM batch ORDER BY rowid")).toEqual([{ value: 1 }, { value: 3 }, { value: 5 }]);
  } finally { store.close(); }
});

test("local batches bound statement retention and respect Bun finalization", () => {
  const store = new Store(":memory:");
  try {
    const calls = track(store);
    store.transaction(() => {
      store.run(insert, 1);
      (store.db as Database).clearQueryCache();
      store.run(insert, 2);
      store.run(insert, 3);
      expect(calls).toHaveLength(2);
      // One slot belongs to the insert above. Only 15 variants can fit.
      for (let i = 0; i < 20; i++) store.run(insert + " /* " + i + " */", i);
      calls.length = 0;
      for (let i = 0; i < 20; i++) store.run(insert + " /* " + i + " */", i);
      expect(calls).toHaveLength(5);
    });
    calls.length = 0;
    store.transaction(() => {
      for (let i = 0; i < 2; i++) {
        store.run(insert + " ".repeat(1024), i);
        store.run("INSERT INTO batch VALUES (42)");
      }
    });
    expect(calls).toHaveLength(4);
    expect(store.one("SELECT count(*) AS n FROM batch").n).toBe(47);
  } finally { store.close(); }
});

test("injected databases keep their own statement lifecycle", () => {
  const store = new Store("synthetic-hosted", new Database(":memory:"));
  try {
    const calls = track(store);
    store.transaction(() => {
      store.run(insert, 1);
      store.run(insert, 2);
    });
    expect(calls).toHaveLength(2);
    expect(store.all("SELECT value FROM batch ORDER BY rowid")).toEqual([{ value: 1 }, { value: 2 }]);
  } finally { store.close(); }
});

test("overlapping batches never share statements between local connections", () => {
  const left = new Store(":memory:"), right = new Store(":memory:");
  try {
    for (const store of [left, right]) store.db.exec("CREATE TABLE batch(value INTEGER)");
    left.transaction(() => {
      left.run(insert, 1);
      right.transaction(() => right.run(insert, 2));
      left.run(insert, 3);
    });
    expect(left.all("SELECT value FROM batch ORDER BY rowid")).toEqual([{ value: 1 }, { value: 3 }]);
    expect(right.all("SELECT value FROM batch")).toEqual([{ value: 2 }]);
  } finally {
    left.close();
    right.close();
  }
});
