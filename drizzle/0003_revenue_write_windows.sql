CREATE TABLE `revenue_write_windows` (
	`person` text PRIMARY KEY NOT NULL,
	`minute` integer NOT NULL,
	`attempts` integer NOT NULL,
	FOREIGN KEY (`person`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
