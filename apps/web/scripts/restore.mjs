// Puts a Scalpel backup file (from Admin > Download backup) back into a database.
//   DATABASE_URL="postgres://..." node scripts/restore.mjs scalpel-backup-2026-12-20.json --yes
// It REPLACES the record, bell, History and security events in that database. Try it on a spare Neon branch first
// (docs/RUNBOOK.md). Without --yes it only checks the file and says what it would do.
import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const [file, flag] = process.argv.slice(2);
if (!file) { console.error("Usage: node scripts/restore.mjs <backup.json> [--yes]"); process.exit(1); }
const b = JSON.parse(readFileSync(file, "utf8"));
if (b.format !== "scalpel-backup-1") { console.error("Not a Scalpel backup file."); process.exit(1); }
// The record's links must be unbroken: each entry points at the one before it.
for (let i = 1; i < b.audit.length; i++) {
  if (b.audit[i].prevHash !== b.audit[i - 1].hash || b.audit[i].seq !== b.audit[i - 1].seq + 1) { console.error(`The record is broken at entry ${i}. Not restoring.`); process.exit(1); }
}
console.log(`Backup from ${new Date(b.at).toISOString()}: ${b.audit.length} record entries, ${b.notes.length} bell messages, ${b.kept.length} History items, ${b.security.length} security events.`);
const url = process.env.DATABASE_URL;
if (!url) { console.error("Set DATABASE_URL to the database to restore into."); process.exit(1); }
console.log(`Target database host: ${new URL(url).host}`);
if (flag !== "--yes") { console.log("Check only. Add --yes to replace that database's contents."); process.exit(0); }

const sql = neon(url);
const q = (text, params = []) => sql.query(text, params);
for (const t of ["audit", "notes", "kept", "security_events"]) await q(`delete from ${t}`);
for (const e of b.audit) await q("insert into audit (seq, at, actor, type, case_id, payload, prev_hash, prev_case_hash, hash) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
  [e.seq, e.at, e.actor, e.type, e.caseId, JSON.stringify(e.payload), e.prevHash, e.prevCaseHash ?? null, e.hash]);
for (const n of b.notes) await q("insert into notes (id, at, recipient, text, link, read) values ($1,$2,$3,$4,$5,$6)", [n.id, n.at, n.to, n.text, n.link, n.read]);
for (const k of b.kept) await q("insert into kept (id, owner, case_id, title, note, lines, from_seq, from_hash, bytes, saved_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
  [k.id, k.owner, k.caseId, k.title, k.note, JSON.stringify(k.lines), k.fromSeq, k.fromHash, k.bytes, k.savedAt]);
for (const x of b.security) await q("insert into security_events (id, at, kind, who, key) values ($1,$2,$3,$4,$5)", [x.id, x.at, x.kind, x.who, x.key]);
for (const t of ["notes", "kept", "security_events"]) await q(`select setval(pg_get_serial_sequence('${t}', 'id'), coalesce((select max(id) from ${t}), 0) + 1, false)`);
if (b.clock) await q("insert into kv (k, v) values ('clock', $1) on conflict (k) do update set v = excluded.v", [JSON.stringify(b.clock)]);
await q("insert into kv (k, v) values ('rev', '1') on conflict (k) do update set v = to_jsonb((kv.v)::text::int + 1)");
console.log("Restored. Open the site's Compliance page and run the record check to confirm nothing changed.");
