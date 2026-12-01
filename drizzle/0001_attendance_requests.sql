CREATE TABLE `correction_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`shift` text NOT NULL,
	`person` text NOT NULL,
	`revision` integer NOT NULL,
	`original_in` integer,
	`original_out` integer,
	`proposed_in` integer NOT NULL,
	`proposed_out` integer,
	`reason` text NOT NULL,
	`created` integer NOT NULL,
	`status` text NOT NULL,
	`reviewed` integer,
	`reviewer` text,
	`note` text,
	FOREIGN KEY (`shift`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_pending_request_per_shift` ON `correction_requests` (`shift`) WHERE status='pending';--> statement-breakpoint
CREATE INDEX `requests_by_employee` ON `correction_requests` (`person`,`created`);--> statement-breakpoint
CREATE INDEX `requests_by_status` ON `correction_requests` (`status`,`created`);