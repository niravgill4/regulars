CREATE TABLE `calibration_records` (
	`id` text PRIMARY KEY NOT NULL,
	`vendor_id` text NOT NULL,
	`run_at` text NOT NULL,
	`seed` integer NOT NULL,
	`holdout_weeks` integer NOT NULL,
	`mape_revenue` real,
	`mape_stops` real,
	`mape_regular_visits` real,
	`coverage_p10_p90` real,
	`bias` real,
	`data_stops_used` integer NOT NULL,
	`data_locations_used` integer NOT NULL,
	`status` text NOT NULL,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `calibration_vendor` ON `calibration_records` (`vendor_id`,`run_at`);--> statement-breakpoint
CREATE TABLE `locations` (
	`id` text PRIMARY KEY NOT NULL,
	`vendor_id` text NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`area_only` integer DEFAULT false NOT NULL,
	`lat` real,
	`lng` real,
	`type` text NOT NULL,
	`permit_status` text DEFAULT 'unknown' NOT NULL,
	`typical_start` text,
	`typical_end` text,
	`notes` text,
	`active` integer DEFAULT true NOT NULL,
	`create_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `locations_id_vendor` ON `locations` (`id`,`vendor_id`);--> statement-breakpoint
CREATE TABLE `regulars` (
	`id` text PRIMARY KEY NOT NULL,
	`vendor_id` text NOT NULL,
	`segment` text NOT NULL,
	`size` real NOT NULL,
	`visit_rate_per_week` real NOT NULL,
	`location_affinity` text NOT NULL,
	`schedule_affinity` text NOT NULL,
	`price_sensitivity` real NOT NULL,
	`loyalty_strength` real NOT NULL,
	`source` text NOT NULL,
	`last_updated` text NOT NULL,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `regulars_vendor` ON `regulars` (`vendor_id`);--> statement-breakpoint
CREATE TABLE `results` (
	`id` text PRIMARY KEY NOT NULL,
	`scenario_id` text NOT NULL,
	`calibration_snapshot_id` text NOT NULL,
	`seed` integer NOT NULL,
	`draws` integer NOT NULL,
	`input_snapshot` text NOT NULL,
	`baseline_forecast` text NOT NULL,
	`scenario_forecast` text NOT NULL,
	`delta` text NOT NULL,
	`by_segment` text NOT NULL,
	`by_location` text NOT NULL,
	`narrative` text,
	`assumptions` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`scenario_id`) REFERENCES `scenarios`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`calibration_snapshot_id`) REFERENCES `calibration_records`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `results_scenario` ON `results` (`scenario_id`);--> statement-breakpoint
CREATE TABLE `scenarios` (
	`id` text PRIMARY KEY NOT NULL,
	`vendor_id` text NOT NULL,
	`name` text NOT NULL,
	`base_period_from` text NOT NULL,
	`base_period_to` text NOT NULL,
	`changes` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`result_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`result_id`) REFERENCES `results`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `scenarios_vendor` ON `scenarios` (`vendor_id`);--> statement-breakpoint
CREATE TABLE `stops` (
	`id` text PRIMARY KEY NOT NULL,
	`vendor_id` text NOT NULL,
	`truck_id` text NOT NULL,
	`location_id` text NOT NULL,
	`date` text NOT NULL,
	`start_time` text,
	`end_time` text,
	`utc_offset` text NOT NULL,
	`gross_sales_cents` integer,
	`transactions_count` integer,
	`temp_c` real,
	`precip_mm` real,
	`wind_kph` real,
	`condition` text,
	`weather_source` text,
	`event_flag` text DEFAULT 'none' NOT NULL,
	`event_note` text,
	`sold_out_at` text,
	`cancelled` integer DEFAULT false NOT NULL,
	`cancel_reason` text,
	`notes` text,
	`create_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`truck_id`,`vendor_id`) REFERENCES `trucks`(`id`,`vendor_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`,`vendor_id`) REFERENCES `locations`(`id`,`vendor_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stops_sales_not_negative" CHECK("stops"."gross_sales_cents" IS NULL OR "stops"."gross_sales_cents" >= 0),
	CONSTRAINT "stops_count_not_negative" CHECK("stops"."transactions_count" IS NULL OR "stops"."transactions_count" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stops_natural_key` ON `stops` (`truck_id`,`location_id`,`date`,`start_time`) WHERE start_time IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `stops_natural_key_no_time` ON `stops` (`truck_id`,`location_id`,`date`) WHERE start_time IS NULL;--> statement-breakpoint
CREATE INDEX `stops_vendor_date` ON `stops` (`vendor_id`,`date`);--> statement-breakpoint
CREATE TABLE `trucks` (
	`id` text PRIMARY KEY NOT NULL,
	`vendor_id` text NOT NULL,
	`name` text NOT NULL,
	`capacity_per_hour` integer,
	`active` integer DEFAULT true NOT NULL,
	`create_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trucks_id_vendor` ON `trucks` (`id`,`vendor_id`);--> statement-breakpoint
CREATE TABLE `vendors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`timezone` text NOT NULL,
	`currency` text NOT NULL,
	`default_menu_currency` text NOT NULL,
	`commissary_address` text,
	`create_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `visits` (
	`id` text PRIMARY KEY NOT NULL,
	`vendor_id` text NOT NULL,
	`stop_id` text NOT NULL,
	`customer_key` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`timestamp` text NOT NULL,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`stop_id`) REFERENCES `stops`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `visits_stop` ON `visits` (`stop_id`);--> statement-breakpoint
CREATE TABLE `weather_cache` (
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`date` text NOT NULL,
	`timezone` text NOT NULL,
	`hours` text NOT NULL,
	`fetched_at` text NOT NULL,
	PRIMARY KEY(`lat`, `lng`, `date`, `timezone`)
);
