import { statSync } from "node:fs";
import type { SQLiteDatabase } from "./sqlite.ts";

export const insertReceipt = "INSERT INTO memory_recalls VALUES (?,?,?,?,?,?)";
export const insertDeliveryLink = "INSERT OR IGNORE INTO memory_delivery_links VALUES(?,?,?,?,?)";
export type DeliveryLinks = () => Iterable<[string,string,string,string,string|null]>;
export const readRevision = "SELECT total_changes() AS local, data_version AS external FROM pragma_data_version";

// A WAL connection cannot distinguish another connection's receipt from
// a grant withdrawal. Stores sharing a file in one JS isolate write receipts
// through a single extra connection. Its data_version sees every external
// commit, including writes by the Stores. Its own change counter detects
// side effects beyond the receipt and its links. Checkpoints and other processes'
// receipts can still force retries.
type Group = { users: number; receipts: number; writer?: SQLiteDatabase };
const groups = new Map<string, Group>();

export function shareReceipts(primary: SQLiteDatabase, open: (path: string) => SQLiteDatabase) {
  const file = primary.query("SELECT file FROM pragma_database_list WHERE name='main'").get()?.file;
  if (!file) return;
  const { dev, ino } = statSync(file, { bigint: true });
  const key = file + "\0" + dev + "/" + ino;
  const group: Group = groups.get(key) ?? { users: 0, receipts: 0 };
  // Keep the single-connection fast path. Once joined, keep the observer
  // until the last Store closes so an outstanding stamp stays meaningful.
  if (group.users && !group.writer) {
    const writer = open(file);
    try {
      writer.exec("PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;");
      const opened = statSync(file, { bigint: true });
      if (opened.dev !== dev || opened.ino !== ino) throw new Error("Atlas database changed while opening for receipts");
      group.writer = writer;
    } catch (error) {
      writer.close();
      throw error;
    }
  }
  group.users++;
  groups.set(key, group);
  return {
    stamp(ownReceipts: number) {
      if (!group.writer) return;
      const local = primary.query("SELECT total_changes() AS n").get().n - ownReceipts;
      const row = group.writer.query(readRevision).get();
      return "shared/" + local + "/" + (row.local - group.receipts) + "/" + row.external;
    },
    insert(values: unknown[], links?:DeliveryLinks) {
      // Never move an insert out of its enclosing transaction.
      if (!group.writer || primary.inTransaction) return;
      const writer=group.writer;
      const record=()=>{
        const result = writer.query(insertReceipt).run(...values);
        if (result.changes !== 1) throw new Error("Unable to record Atlas recall");
        group.receipts++;
        // total_changes includes rolled back statements. Only discount
        // the inserts themselves, never trigger effects or invalidations.
        if (links) for (const link of links())
          group.receipts+=writer.query(insertDeliveryLink).run(...link).changes;
        return result;
      };
      return links ? writer.transaction(record).immediate() : record();
    },
    close() {
      if (--group.users) return;
      groups.delete(key);
      group.writer?.close();
    },
  };
}
