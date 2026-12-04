import {sql} from "drizzle-orm";
import {sqliteTable,text,integer,index,uniqueIndex,check} from "drizzle-orm/sqlite-core";
export const people=sqliteTable("people",{
 id:text().primaryKey(),name:text().notNull(),email:text().unique(),subject:text().unique(),
 discord:text().notNull().default(""),discord_id:text().unique(),active:integer().notNull().default(1),
 sample:integer().notNull().default(0),revision:integer().notNull().default(1)
});
export const models=sqliteTable("models",{
 id:text().primaryKey(),name:text().notNull().unique(),active:integer().notNull().default(1),sample:integer().notNull().default(0),revision:integer().notNull().default(1)
});
export const shifts=sqliteTable("shifts",{
 id:text().primaryKey(),person:text().notNull().references(()=>people.id),model:text().notNull().references(()=>models.id),
 start:integer().notNull(),end:integer().notNull(),clock_in:integer(),clock_out:integer(),
 cancelled:integer().notNull().default(0),revision:integer().notNull().default(1),sample:integer().notNull().default(0)
},t=>[index("by_person_start").on(t.person,t.start),index("by_start").on(t.start),
 uniqueIndex("single_clock").on(t.person).where(sql`clock_in IS NOT NULL AND clock_out IS NULL`),
 check("shift_order",sql`end > start`),check("session_order",sql`clock_out IS NULL OR (clock_in IS NOT NULL AND clock_out >= clock_in)`)]);
export const events=sqliteTable("events",{id:text().primaryKey(),shift:text().notNull().references(()=>shifts.id),at:integer().notNull(),kind:text().notNull(),actor:text().notNull(),detail:text().notNull()},t=>[index("events_by_shift").on(t.shift,t.at)]);
export const config=sqliteTable("config",{id:integer().primaryKey(),grace:integer().notNull(),absent:integer().notNull()});
export const gate=sqliteTable("write_guard",{id:integer().primaryKey(),ok:integer().notNull()},t=>[check("valid_write",sql`ok=1`)]);
export const imports=sqliteTable("imports",{id:text().primaryKey(),total:integer().notNull(),actor:text().notNull(),at:integer().notNull()});
export const bootstrap=sqliteTable("bootstrap",{id:integer().primaryKey(),at:integer().notNull()});
export const correctionRequests=sqliteTable("correction_requests",{
 id:text().primaryKey(),shift:text().notNull().references(()=>shifts.id),person:text().notNull().references(()=>people.id),
 revision:integer().notNull(),original_in:integer(),original_out:integer(),proposed_in:integer().notNull(),proposed_out:integer(),
 reason:text().notNull(),created:integer().notNull(),status:text().notNull(),reviewed:integer(),reviewer:text(),note:text()
},t=>[uniqueIndex("one_pending_request_per_shift").on(t.shift).where(sql`status='pending'`),
 index("requests_by_employee").on(t.person,t.created),index("requests_by_status").on(t.status,t.created)]);
export const revenueSubmissions=sqliteTable('revenue_submissions',{
 id:text().primaryKey(),shift:text().notNull().unique().references(()=>shifts.id),person:text().notNull().references(()=>people.id),model:text().notNull().references(()=>models.id),
 shift_start:integer().notNull(),cents:integer().notNull(),description:text().notNull(),evidence_key:text().notNull(),mime:text().notNull(),created:integer().notNull(),updated:integer().notNull(),revision:integer().notNull().default(1),status:text().notNull().default('pending'),reviewed:integer(),reviewer:text(),reviewer_id:text(),reason:text()
},t=>[index('revenue_by_date').on(t.shift_start,t.person,t.model),index('revenue_by_status').on(t.status,t.shift_start),check('revenue_status',sql`status IN ('pending','approved','rejected')`),check('revenue_cents',sql`cents >= 0 AND cents <= 99999999999`)]);
export const revenueAudit=sqliteTable('revenue_audit',{
 id:text().primaryKey(),submission:text().notNull().references(()=>revenueSubmissions.id),at:integer().notNull(),actor:text().notNull(),actor_id:text().notNull(),action:text().notNull(),before_json:text(),after_json:text().notNull(),note:text().notNull()
},t=>[index('revenue_audit_by_submission').on(t.submission,t.at)]);

export const revenueWriteWindows = sqliteTable("revenue_write_windows", {
  person: text().primaryKey().references(() => people.id),
  minute: integer().notNull(),
  attempts: integer().notNull()
});
