CREATE TABLE `revenue_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`submission` text NOT NULL,
	`at` integer NOT NULL,
	`actor` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`before_json` text,
	`after_json` text NOT NULL,
	`note` text NOT NULL,
	FOREIGN KEY (`submission`) REFERENCES `revenue_submissions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `revenue_audit_by_submission` ON `revenue_audit` (`submission`,`at`);--> statement-breakpoint
CREATE TABLE `revenue_submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`shift` text NOT NULL,
	`person` text NOT NULL,
	`model` text NOT NULL,
	`shift_start` integer NOT NULL,
	`cents` integer NOT NULL,
	`description` text NOT NULL,
	`evidence_key` text NOT NULL,
	`mime` text NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reviewed` integer,
	`reviewer` text,
	`reviewer_id` text,
	`reason` text,
	FOREIGN KEY (`shift`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`model`) REFERENCES `models`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "revenue_status" CHECK(status IN ('pending','approved','rejected')),
	CONSTRAINT "revenue_cents" CHECK(cents >= 0 AND cents <= 99999999999)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `revenue_submissions_shift_unique` ON `revenue_submissions` (`shift`);--> statement-breakpoint
CREATE INDEX `revenue_by_date` ON `revenue_submissions` (`shift_start`,`person`,`model`);--> statement-breakpoint
CREATE INDEX `revenue_by_status` ON `revenue_submissions` (`status`,`shift_start`);