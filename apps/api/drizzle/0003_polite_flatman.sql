CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`vendor_id` text NOT NULL,
	`kind` text NOT NULL,
	`scenario_id` text,
	`status` text NOT NULL,
	`step` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`error_code` text,
	`error_message` text,
	`input` text,
	`created_at` text NOT NULL,
	`heartbeat_at` text,
	`finished_at` text,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scenario_id`) REFERENCES `scenarios`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `jobs_status` ON `jobs` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `jobs_scenario` ON `jobs` (`scenario_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_active` ON `jobs` (`scenario_id`) WHERE status IN ('queued', 'running');--> statement-breakpoint
CREATE TABLE `run_log` (
	`job_id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `owners`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `run_log_owner` ON `run_log` (`owner_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `calibration_records` ADD `history` text;--> statement-breakpoint
ALTER TABLE `calibration_records` ADD `history_hash` text;--> statement-breakpoint
ALTER TABLE `results` ADD `narrative_source` text;--> statement-breakpoint
ALTER TABLE `results` ADD `details` text;--> statement-breakpoint
ALTER TABLE `scenarios` ADD `summary` text;--> statement-breakpoint
ALTER TABLE `scenarios` ADD `create_hash` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `scenarios` ADD `updated_at` text DEFAULT '' NOT NULL;