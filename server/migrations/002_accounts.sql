CREATE TABLE private_objects(key TEXT PRIMARY KEY, bytes bytea NOT NULL, mime TEXT NOT NULL);
CREATE TABLE accounts(
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('owner','admin','employee')),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
 reason text, discord text, verified bigint, password TEXT, created bigint NOT NULL, decided bigint, decided_by TEXT REFERENCES accounts(id)
);
CREATE UNIQUE INDEX one_owner ON accounts(role) WHERE role='owner';
CREATE TABLE sessions(hash TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), expires bigint NOT NULL);
CREATE TABLE password_links(id TEXT PRIMARY KEY, account TEXT NOT NULL UNIQUE REFERENCES accounts(id), expires bigint NOT NULL);
CREATE TABLE mail_jobs(id TEXT PRIMARY KEY, recipient TEXT NOT NULL, kind TEXT NOT NULL, link TEXT, attempts INTEGER NOT NULL DEFAULT 0, due bigint NOT NULL);
CREATE TABLE auth_limits(key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires bigint NOT NULL);
CREATE TABLE infloww_cursor(stream TEXT PRIMARY KEY, cursor TEXT, synced bigint NOT NULL);

CREATE TABLE verification_links(id TEXT PRIMARY KEY, account TEXT NOT NULL UNIQUE REFERENCES accounts(id), expires bigint NOT NULL);
CREATE INDEX mail_due ON mail_jobs(due);
CREATE TABLE infloww_people(external_id text PRIMARY KEY, person text UNIQUE NOT NULL REFERENCES people(id));
CREATE TABLE infloww_records(stream text NOT NULL, external_id text NOT NULL, payload jsonb NOT NULL, synced bigint NOT NULL, PRIMARY KEY(stream,external_id));
ALTER TABLE revenue_submissions ADD CONSTRAINT private_evidence FOREIGN KEY(evidence_key) REFERENCES private_objects(key);
