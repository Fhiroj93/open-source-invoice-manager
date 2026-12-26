import type { Database, SqlJsStatic } from "sql.js";

/** The part of node:sqlite that this project uses, on top of SQLite compiled for the browser. */
export class BrowserSqlite {
  private db: Database;
  dirty = false;
  constructor(lib: SqlJsStatic, data?: Uint8Array | null) { this.db = new lib.Database(data ?? undefined); }
  exec(sql: string) { this.db.exec(sql); this.dirty ||= /^\s*(create|insert|update|delete|pragma user_version=|commit)/i.test(sql); }
  prepare(sql: string) {
    const rows = (p: unknown[], one: boolean) => {
      const s = this.db.prepare(sql), out: Record<string, unknown>[] = [];
      try { s.bind(p as never); while (s.step()) { out.push(s.getAsObject()); if (one) break; } } finally { s.free(); }
      return out;
    };
    return {
      all: (...p: unknown[]) => rows(p, false),
      get: (...p: unknown[]) => rows(p, true)[0],
      run: (...p: unknown[]) => { rows(p, false); this.dirty = true; return { changes: this.db.getRowsModified(), lastInsertRowid: this.db.exec("select last_insert_rowid()")[0].values[0][0] }; },
    };
  }
  /** Exporting resets the connection, so the settings have to be repeated. */
  export(): Uint8Array { const d = this.db.export(); this.db.exec("pragma foreign_keys=on"); this.dirty = false; return d; }
  close() { this.db.close(); }
}
