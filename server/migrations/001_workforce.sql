CREATE TABLE "bootstrap" (
	"id" integer PRIMARY KEY NOT NULL,
	"at" bigint NOT NULL
);

CREATE TABLE "config" (
	"id" integer PRIMARY KEY NOT NULL,
	"grace" integer NOT NULL,
	"absent" integer NOT NULL
);

CREATE TABLE "people" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"subject" text,
	"discord" text DEFAULT '' NOT NULL,
	"discord_id" text,
	"active" integer DEFAULT 1 NOT NULL,
	"sample" integer DEFAULT 0 NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);

CREATE TABLE "models" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" integer DEFAULT 1 NOT NULL,
	"sample" integer DEFAULT 0 NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);

CREATE TABLE "shifts" (
	"id" text PRIMARY KEY NOT NULL,
	"person" text NOT NULL,
	"model" text NOT NULL,
	"start" bigint NOT NULL,
	"end" bigint NOT NULL,
	"clock_in" bigint,
	"clock_out" bigint,
	"cancelled" integer DEFAULT 0 NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"sample" integer DEFAULT 0 NOT NULL,
	FOREIGN KEY ("person") REFERENCES "people"("id") ON UPDATE no action ON DELETE no action,
	FOREIGN KEY ("model") REFERENCES "models"("id") ON UPDATE no action ON DELETE no action,
	CONSTRAINT "shift_order" CHECK("end" > start),
	CONSTRAINT "session_order" CHECK(clock_out IS NULL OR (clock_in IS NOT NULL AND clock_out >= clock_in))
);

CREATE TABLE "events" (
    rowid bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
	"id" text PRIMARY KEY NOT NULL,
	"shift" text NOT NULL,
	"at" bigint NOT NULL,
	"kind" text NOT NULL,
	"actor" text NOT NULL,
	"detail" text NOT NULL,
	FOREIGN KEY ("shift") REFERENCES "shifts"("id") ON UPDATE no action ON DELETE no action
);

CREATE TABLE "write_guard" (
	"id" integer PRIMARY KEY NOT NULL,
	"ok" integer NOT NULL,
	CONSTRAINT "valid_write" CHECK(ok=1)
);

CREATE TABLE "imports" (
	"id" text PRIMARY KEY NOT NULL,
	"total" integer NOT NULL,
	"actor" text NOT NULL,
	"at" bigint NOT NULL
);

CREATE TABLE "correction_requests" (
    rowid bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
	"id" text PRIMARY KEY NOT NULL,
	"shift" text NOT NULL,
	"person" text NOT NULL,
	"revision" integer NOT NULL,
	"original_in" bigint,
	"original_out" bigint,
	"proposed_in" bigint NOT NULL,
	"proposed_out" bigint,
	"reason" text NOT NULL,
	"created" bigint NOT NULL,
	"status" text NOT NULL,
	"reviewed" bigint,
	"reviewer" text,
	"note" text,
	FOREIGN KEY ("shift") REFERENCES "shifts"("id") ON UPDATE no action ON DELETE no action,
	FOREIGN KEY ("person") REFERENCES "people"("id") ON UPDATE no action ON DELETE no action
);

CREATE TABLE "revenue_submissions" (
    rowid bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
	"id" text PRIMARY KEY NOT NULL,
	"shift" text NOT NULL,
	"person" text NOT NULL,
	"model" text NOT NULL,
	"shift_start" bigint NOT NULL,
	"cents" bigint NOT NULL,
	"description" text NOT NULL,
	"evidence_key" text NOT NULL,
	"mime" text NOT NULL,
	"created" bigint NOT NULL,
	"updated" bigint NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewed" bigint,
	"reviewer" text,
	"reviewer_id" text,
	"reason" text,
	FOREIGN KEY ("shift") REFERENCES "shifts"("id") ON UPDATE no action ON DELETE no action,
	FOREIGN KEY ("person") REFERENCES "people"("id") ON UPDATE no action ON DELETE no action,
	FOREIGN KEY ("model") REFERENCES "models"("id") ON UPDATE no action ON DELETE no action,
	CONSTRAINT "revenue_status" CHECK(status IN ('pending','approved','rejected')),
	CONSTRAINT "revenue_cents" CHECK(cents >= 0 AND cents <= 99999999999)
);

CREATE TABLE "revenue_audit" (
    rowid bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
	"id" text PRIMARY KEY NOT NULL,
	"submission" text NOT NULL,
	"at" bigint NOT NULL,
	"actor" text NOT NULL,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"before_json" text,
	"after_json" text NOT NULL,
	"note" text NOT NULL,
	FOREIGN KEY ("submission") REFERENCES "revenue_submissions"("id") ON UPDATE no action ON DELETE no action
);

CREATE TABLE "revenue_write_windows" (
	"person" text PRIMARY KEY NOT NULL,
	"minute" integer NOT NULL,
	"attempts" integer NOT NULL,
	FOREIGN KEY ("person") REFERENCES "people"("id") ON UPDATE no action ON DELETE no action
);

CREATE INDEX "events_by_shift" ON "events" ("shift","at");

CREATE UNIQUE INDEX "models_name_unique" ON "models" ("name");

CREATE UNIQUE INDEX "people_email_unique" ON "people" ("email");

CREATE UNIQUE INDEX "people_subject_unique" ON "people" ("subject");

CREATE UNIQUE INDEX "people_discord_id_unique" ON "people" ("discord_id");

CREATE INDEX "by_person_start" ON "shifts" ("person","start");

CREATE INDEX "by_start" ON "shifts" ("start");

CREATE UNIQUE INDEX "single_clock" ON "shifts" ("person") WHERE clock_in IS NOT NULL AND clock_out IS NULL;

CREATE UNIQUE INDEX "one_pending_request_per_shift" ON "correction_requests" ("shift") WHERE status='pending';

CREATE INDEX "requests_by_employee" ON "correction_requests" ("person","created");

CREATE INDEX "requests_by_status" ON "correction_requests" ("status","created");

CREATE INDEX "revenue_audit_by_submission" ON "revenue_audit" ("submission","at");

CREATE UNIQUE INDEX "revenue_submissions_shift_unique" ON "revenue_submissions" ("shift");

CREATE INDEX "revenue_by_date" ON "revenue_submissions" ("shift_start","person","model");

CREATE INDEX "revenue_by_status" ON "revenue_submissions" ("status","shift_start");
