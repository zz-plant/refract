import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { ClaimObject, EvidenceEvent, HiddenField, Revision } from "@refract-org/evidence-graph";
import { createEventIdentity } from "@refract-org/evidence-graph";

export interface PersistenceConfig {
  dbPath: string;
}

export interface CheckpointRecord {
  scopeKey: string;
  pageTitle: string;
  lastRevId: number;
  stateJson: string;
  updatedAt: string;
}

export type StoredEvent = EvidenceEvent & {
  eventId: string;
  pageTitle: string;
};

export interface EventQuery {
  pageTitle?: string;
  pages?: readonly string[];
  eventType?: string;
  eventTypes?: readonly string[];
  since?: string;
  until?: string;
  section?: string;
  fact?: string;
  factDetailContains?: string;
  domain?: string;
  directionSignal?: string;
  textSearch?: string;
  unsourcedOnly?: boolean;
  limit?: number;
  offset?: number;
  order?: "asc" | "desc";
}

export type EventGroupBy = "page" | "eventType" | "section" | "month" | "domain";

export interface EventGroupCount {
  key: string;
  count: number;
}

export interface PersistenceAdapter {
  insertRevision(rev: Revision): void;
  insertRevisions(revisions: Revision[]): void;
  getRevisions(pageTitle: string, options?: { limit?: number; direction?: "newer" | "older" }): Revision[];
  /** Remove these revisions, as when the wiki no longer shows them. Events stored from them stay. */
  deleteRevisions(revIds: readonly number[]): void;
  hasRevision(revId: number): boolean;
  getLatestTimestamp(pageTitle: string): string | undefined;
  insertClaim(claim: ClaimObject): void;
  getClaims(pageTitle: string): Array<{
    claim_id: string;
    identity_key: string;
    current_state: string;
    proposition_type: string;
    first_seen_rev_id: number;
    first_seen_at: string;
  }>;
  saveCheckpoint(scopeKey: string, pageTitle: string, lastRevId: number, stateJson: string): void;
  getCheckpoint(scopeKey: string): CheckpointRecord | undefined;
  deleteCheckpoint(scopeKey: string): void;
  insertEvents(pageTitle: string, events: readonly EvidenceEvent[]): number;
  queryEvents(query?: EventQuery): StoredEvent[];
  countEvents(query?: EventQuery): number;
  aggregateEvents(groupBy: EventGroupBy, query?: EventQuery): EventGroupCount[];
  close(): void;
}

export class Persistence implements PersistenceAdapter {
  private db: DatabaseSync;
  private insertRevStmt: StatementSync;
  private deleteRevStmt: StatementSync;
  private insertClaimStmt: StatementSync;
  private saveCheckpointStmt: StatementSync;
  private deleteCheckpointStmt: StatementSync;
  private insertEventStmt: StatementSync;
  private deleteEventFactsStmt: StatementSync;
  private insertEventFactStmt: StatementSync;
  private deleteEventFtsStmt: StatementSync;
  private insertEventFtsStmt: StatementSync;
  private getRevisionsAsc: StatementSync;
  private getRevisionsDesc: StatementSync;
  private hasRevisionQuery: StatementSync;
  private latestTimestampQuery: StatementSync;
  private getClaimsQuery: StatementSync;
  private getCheckpointQuery: StatementSync;

  constructor(config: PersistenceConfig) {
    this.db = new DatabaseSync(config.dbPath);
    this.db.exec("PRAGMA journal_mode=WAL");
    this.db.exec("PRAGMA synchronous=NORMAL");
    this.db.exec("PRAGMA cache_size=-64000");
    this.db.exec("PRAGMA mmap_size=268435456");
    this.db.exec("PRAGMA busy_timeout=5000");
    this.migrate();

    this.insertRevStmt = this.db.prepare(`
      INSERT OR REPLACE INTO revisions
        (rev_id, page_id, page_title, timestamp, comment, content, size, minor, parent_id, content_available, hidden)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.deleteRevStmt = this.db.prepare("DELETE FROM revisions WHERE rev_id = ?");
    this.insertClaimStmt = this.db.prepare(`
      INSERT OR REPLACE INTO claims
        (claim_id, identity_key, page_title, page_id, current_state,
         proposition_type, first_seen_rev_id, first_seen_at,
         last_seen_rev_id, last_seen_at, phase)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.saveCheckpointStmt = this.db.prepare(`
      INSERT OR REPLACE INTO checkpoints
        (scope_key, page_title, last_rev_id, state_json, updated_at)
      VALUES (?, ?, ?, ?, datetime('now'))
    `);
    this.deleteCheckpointStmt = this.db.prepare("DELETE FROM checkpoints WHERE scope_key = ?");
    this.insertEventStmt = this.db.prepare(`
      INSERT OR REPLACE INTO events
        (event_id, page_title, event_type, from_rev_id, to_rev_id, timestamp, section,
         before_text, after_text, layer, edit_magnitude, content_change, direction_signal, json_payload)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.deleteEventFactsStmt = this.db.prepare("DELETE FROM event_facts WHERE event_id = ?");
    this.insertEventFactStmt = this.db.prepare(
      "INSERT OR IGNORE INTO event_facts (event_id, fact, detail) VALUES (?, ?, ?)",
    );
    this.deleteEventFtsStmt = this.db.prepare("DELETE FROM events_fts WHERE event_id = ?");
    this.insertEventFtsStmt = this.db.prepare(
      "INSERT INTO events_fts (event_id, page_title, section, before_text, after_text) VALUES (?, ?, ?, ?, ?)",
    );
    this.getRevisionsAsc = this.db.prepare(`
      SELECT rev_id, page_id, page_title, timestamp, comment, content, size, minor, parent_id, content_available, hidden
      FROM revisions
      WHERE page_title = ?
      ORDER BY timestamp ASC
      LIMIT ?
    `);
    this.getRevisionsDesc = this.db.prepare(`
      SELECT rev_id, page_id, page_title, timestamp, comment, content, size, minor, parent_id, content_available, hidden
      FROM revisions
      WHERE page_title = ?
      ORDER BY timestamp DESC
      LIMIT ?
    `);
    this.hasRevisionQuery = this.db.prepare("SELECT 1 FROM revisions WHERE rev_id = ? LIMIT 1");
    this.latestTimestampQuery = this.db.prepare("SELECT MAX(timestamp) as latest FROM revisions WHERE page_title = ?");
    this.getClaimsQuery = this.db.prepare(`
      SELECT claim_id, identity_key, current_state, proposition_type,
             first_seen_rev_id, first_seen_at
      FROM claims WHERE page_title = ?
    `);
    this.getCheckpointQuery = this.db.prepare(`
      SELECT scope_key, page_title, last_rev_id, state_json, updated_at
      FROM checkpoints WHERE scope_key = ? LIMIT 1
    `);
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS revisions (
        rev_id INTEGER PRIMARY KEY,
        page_id INTEGER NOT NULL,
        page_title TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        comment TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        size INTEGER NOT NULL DEFAULT 0,
        minor INTEGER NOT NULL DEFAULT 0,
        fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    const columns = this.db.prepare("PRAGMA table_info(revisions)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "parent_id"))
      this.db.exec("ALTER TABLE revisions ADD COLUMN parent_id INTEGER");
    if (!columns.some((column) => column.name === "content_available"))
      this.db.exec("ALTER TABLE revisions ADD COLUMN content_available INTEGER");
    if (!columns.some((column) => column.name === "hidden"))
      this.db.exec("ALTER TABLE revisions ADD COLUMN hidden TEXT");

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_revisions_page
      ON revisions(page_title, timestamp)
    `);

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS claims (
        claim_id TEXT PRIMARY KEY,
        identity_key TEXT NOT NULL,
        page_title TEXT NOT NULL,
        page_id INTEGER NOT NULL,
        current_state TEXT NOT NULL DEFAULT 'absent',
        proposition_type TEXT NOT NULL DEFAULT 'unknown',
        first_seen_rev_id INTEGER NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_rev_id INTEGER,
        last_seen_at TEXT,
        phase TEXT NOT NULL DEFAULT 'Phase 0',
        stored_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_claims_page
      ON claims(page_title)
    `);

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS checkpoints (
        scope_key TEXT PRIMARY KEY,
        page_title TEXT NOT NULL,
        last_rev_id INTEGER NOT NULL,
        state_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        event_id TEXT PRIMARY KEY,
        page_title TEXT NOT NULL,
        event_type TEXT NOT NULL,
        from_rev_id INTEGER NOT NULL,
        to_rev_id INTEGER NOT NULL,
        timestamp TEXT NOT NULL,
        section TEXT NOT NULL DEFAULT '',
        before_text TEXT NOT NULL DEFAULT '',
        after_text TEXT NOT NULL DEFAULT '',
        layer TEXT NOT NULL DEFAULT 'observed',
        edit_magnitude TEXT,
        content_change TEXT,
        direction_signal TEXT,
        json_payload TEXT NOT NULL
      )
    `);

    this.db.exec("CREATE INDEX IF NOT EXISTS idx_events_page_ts ON events(page_title, timestamp)");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_events_type_ts ON events(event_type, timestamp)");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_events_ts ON events(timestamp)");

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS event_facts (
        event_id TEXT NOT NULL,
        fact TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (event_id, fact, detail)
      )
    `);

    this.db.exec("CREATE INDEX IF NOT EXISTS idx_event_facts_fact ON event_facts(fact, detail)");

    this.db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
        event_id UNINDEXED,
        page_title,
        section,
        before_text,
        after_text
      )
    `);
  }

  insertRevision(rev: Revision): void {
    this.insertRevStmt.run(
      rev.revId,
      rev.pageId,
      rev.pageTitle,
      rev.timestamp,
      rev.comment,
      rev.content,
      rev.size,
      rev.minor ? 1 : 0,
      rev.parentId ?? null,
      rev.contentAvailable === undefined ? null : rev.contentAvailable ? 1 : 0,
      rev.hidden?.length ? rev.hidden.join(",") : null,
    );
  }

  insertRevisions(revisions: Revision[]): void {
    this.transaction(() => {
      for (const rev of revisions) {
        this.insertRevision(rev);
      }
    });
  }

  getRevisions(pageTitle: string, options?: { limit?: number; direction?: "newer" | "older" }): Revision[] {
    const dir = options?.direction === "newer" ? this.getRevisionsAsc : this.getRevisionsDesc;
    const limit = options?.limit ?? 100;
    const rows = dir.all(pageTitle, limit) as Array<{
      rev_id: number;
      page_id: number;
      page_title: string;
      timestamp: string;
      comment: string;
      content: string;
      size: number;
      minor: number;
      parent_id?: number | null;
      content_available?: number | null;
      hidden?: string | null;
    }>;

    return rows.map((r) => ({
      revId: r.rev_id,
      parentId: r.parent_id ?? undefined,
      contentAvailable: r.content_available == null ? undefined : r.content_available === 1,
      ...(r.hidden ? { hidden: r.hidden.split(",") as HiddenField[] } : {}),
      pageId: r.page_id,
      pageTitle: r.page_title,
      timestamp: r.timestamp,
      comment: r.comment,
      content: r.content,
      size: r.size,
      minor: r.minor === 1,
    }));
  }

  deleteRevisions(revIds: readonly number[]): void {
    this.transaction(() => {
      for (const revId of revIds) this.deleteRevStmt.run(revId);
    });
  }

  hasRevision(revId: number): boolean {
    const row = this.hasRevisionQuery.get(revId);
    return row != null;
  }

  getLatestTimestamp(pageTitle: string): string | undefined {
    const row = this.latestTimestampQuery.get(pageTitle) as { latest: string | null } | undefined;
    return row?.latest ?? undefined;
  }

  insertClaim(claim: ClaimObject): void {
    this.insertClaimStmt.run(
      claim.identity.claimId,
      claim.identity.identityKey,
      claim.identity.pageTitle,
      claim.identity.pageId,
      claim.currentState,
      claim.propositionType,
      claim.lineage.firstSeenRevisionId,
      claim.lineage.firstSeenAt,
      claim.lineage.lastSeenRevisionId ?? null,
      claim.lineage.lastSeenAt ?? null,
      claim.phase,
    );
  }

  getClaims(pageTitle: string): Array<{
    claim_id: string;
    identity_key: string;
    current_state: string;
    proposition_type: string;
    first_seen_rev_id: number;
    first_seen_at: string;
  }> {
    return this.getClaimsQuery.all(pageTitle) as Array<{
      claim_id: string;
      identity_key: string;
      current_state: string;
      proposition_type: string;
      first_seen_rev_id: number;
      first_seen_at: string;
    }>;
  }

  saveCheckpoint(scopeKey: string, pageTitle: string, lastRevId: number, stateJson: string): void {
    this.saveCheckpointStmt.run(scopeKey, pageTitle, lastRevId, stateJson);
  }

  getCheckpoint(scopeKey: string): CheckpointRecord | undefined {
    const row = this.getCheckpointQuery.get(scopeKey) as
      | {
          scope_key: string;
          page_title: string;
          last_rev_id: number;
          state_json: string;
          updated_at: string;
        }
      | null
      | undefined;
    if (!row) return undefined;
    return {
      scopeKey: row.scope_key,
      pageTitle: row.page_title,
      lastRevId: row.last_rev_id,
      stateJson: row.state_json,
      updatedAt: row.updated_at,
    };
  }

  deleteCheckpoint(scopeKey: string): void {
    this.deleteCheckpointStmt.run(scopeKey);
  }

  insertEvents(pageTitle: string, events: readonly EvidenceEvent[]): number {
    if (events.length === 0) return 0;
    let count = 0;
    this.transaction(() => {
      for (const event of events) {
        const eventId = event.eventId ?? createEventIdentity(event);
        const stored: StoredEvent = { ...event, eventId, pageTitle };
        this.insertEventStmt.run(
          eventId,
          pageTitle,
          event.eventType,
          event.fromRevisionId,
          event.toRevisionId,
          event.timestamp,
          event.section ?? "",
          event.before ?? "",
          event.after ?? "",
          event.layer ?? "observed",
          event.editMagnitude ?? null,
          event.contentChange ?? null,
          event.directionSignal ?? null,
          JSON.stringify(stored),
        );
        this.deleteEventFactsStmt.run(eventId);
        for (const f of event.deterministicFacts ?? []) {
          this.insertEventFactStmt.run(eventId, f.fact, f.detail ?? "");
        }
        this.deleteEventFtsStmt.run(eventId);
        this.insertEventFtsStmt.run(eventId, pageTitle, event.section ?? "", event.before ?? "", event.after ?? "");
        count++;
      }
    });
    return count;
  }

  private transaction(fn: () => void): void {
    this.db.exec("BEGIN");
    try {
      fn();
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  private buildEventFilter(query: EventQuery): { whereSql: string; params: Array<string | number> } {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (query.pageTitle) {
      clauses.push("e.page_title = ?");
      params.push(query.pageTitle);
    }
    if (query.pages && query.pages.length > 0) {
      clauses.push(`e.page_title IN (${query.pages.map(() => "?").join(", ")})`);
      params.push(...query.pages);
    }
    if (query.eventType) {
      clauses.push("e.event_type = ?");
      params.push(query.eventType);
    }
    if (query.eventTypes && query.eventTypes.length > 0) {
      clauses.push(`e.event_type IN (${query.eventTypes.map(() => "?").join(", ")})`);
      params.push(...query.eventTypes);
    }
    if (query.since) {
      clauses.push("e.timestamp >= ?");
      params.push(query.since);
    }
    if (query.until) {
      clauses.push("e.timestamp <= ?");
      params.push(query.until);
    }
    if (query.section !== undefined) {
      clauses.push("e.section = ?");
      params.push(query.section);
    }
    if (query.directionSignal) {
      clauses.push("e.direction_signal = ?");
      params.push(query.directionSignal);
    }
    if (query.fact || query.factDetailContains) {
      const subClauses: string[] = ["f.event_id = e.event_id"];
      if (query.fact) {
        subClauses.push("f.fact = ?");
        params.push(query.fact);
      }
      if (query.factDetailContains) {
        subClauses.push("f.detail LIKE ?");
        params.push(`%${query.factDetailContains}%`);
      }
      clauses.push(`EXISTS (SELECT 1 FROM event_facts f WHERE ${subClauses.join(" AND ")})`);
    }
    if (query.domain) {
      clauses.push(
        "EXISTS (SELECT 1 FROM event_facts f WHERE f.event_id = e.event_id AND f.fact = 'citation_source' AND f.detail LIKE ?)",
      );
      params.push(`domain=${query.domain.toLowerCase()} %`);
    }
    if (query.unsourcedOnly) {
      clauses.push("e.event_type = 'citation_removed'");
      clauses.push(
        "EXISTS (SELECT 1 FROM event_facts f WHERE f.event_id = e.event_id AND f.fact = 'citation_anchor_status' AND f.detail LIKE '%unsourced=%' AND f.detail NOT LIKE '%unsourced=0')",
      );
    }
    if (query.textSearch?.trim()) {
      const terms = query.textSearch
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => `"${t.replaceAll('"', '""')}"`)
        .join(" ");
      if (terms) {
        clauses.push("e.event_id IN (SELECT event_id FROM events_fts WHERE events_fts MATCH ?)");
        params.push(terms);
      }
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    return { whereSql, params };
  }

  queryEvents(query: EventQuery = {}): StoredEvent[] {
    const { whereSql, params } = this.buildEventFilter(query);
    const dir = query.order === "desc" ? "DESC" : "ASC";
    const limit = query.limit ?? 1000;
    const offset = query.offset ?? 0;
    const sql = `SELECT e.json_payload FROM events e ${whereSql} ORDER BY e.timestamp ${dir}, e.event_id ASC LIMIT ? OFFSET ?`;
    const rows = this.db.prepare(sql).all(...params, limit, offset) as Array<{ json_payload: string }>;
    return rows.map((r) => JSON.parse(r.json_payload) as StoredEvent);
  }

  countEvents(query: EventQuery = {}): number {
    const { whereSql, params } = this.buildEventFilter(query);
    const sql = `SELECT COUNT(*) as total FROM events e ${whereSql}`;
    const row = this.db.prepare(sql).get(...params) as { total: number } | undefined;
    return row?.total ?? 0;
  }

  aggregateEvents(groupBy: EventGroupBy, query: EventQuery = {}): EventGroupCount[] {
    const { whereSql, params } = this.buildEventFilter(query);
    if (groupBy === "domain") {
      const sql = `
        SELECT
          substr(f.detail, 8, instr(substr(f.detail, 8), ' ') - 1) as grp,
          COUNT(*) as cnt
        FROM events e
        JOIN event_facts f ON f.event_id = e.event_id AND f.fact = 'citation_source'
        ${whereSql}
        GROUP BY grp
        ORDER BY cnt DESC, grp ASC
      `;
      const rows = this.db.prepare(sql).all(...params) as Array<{ grp: string; cnt: number }>;
      return rows.filter((r) => r.grp).map((r) => ({ key: r.grp, count: r.cnt }));
    }

    const groupExpr =
      groupBy === "page"
        ? "e.page_title"
        : groupBy === "eventType"
          ? "e.event_type"
          : groupBy === "section"
            ? "e.section"
            : "substr(e.timestamp, 1, 7)";
    const sql = `
      SELECT ${groupExpr} as grp, COUNT(*) as cnt
      FROM events e
      ${whereSql}
      GROUP BY grp
      ORDER BY cnt DESC, grp ASC
    `;
    const rows = this.db.prepare(sql).all(...params) as Array<{ grp: string; cnt: number }>;
    return rows.map((r) => ({ key: r.grp ?? "", count: r.cnt }));
  }

  close(): void {
    this.db.close();
  }
}
