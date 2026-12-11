CREATE TABLE `notices` (
	`key` text PRIMARY KEY NOT NULL,
	`at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
