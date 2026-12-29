CREATE TABLE "calibration_records" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"run_at" text NOT NULL,
	"seed" integer NOT NULL,
	"holdout_weeks" integer NOT NULL,
	"mape_revenue" double precision,
	"mape_stops" double precision,
	"mape_regular_visits" double precision,
	"coverage_p10_p90" double precision,
	"bias" double precision,
	"data_stops_used" integer NOT NULL,
	"data_locations_used" integer NOT NULL,
	"status" text NOT NULL,
	"engine_output" jsonb
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"area_only" boolean DEFAULT false NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"type" text NOT NULL,
	"permit_status" text DEFAULT 'unknown' NOT NULL,
	"typical_start" text,
	"typical_end" text,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"create_hash" text NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "locations_id_vendor" UNIQUE("id","vendor_id")
);
--> statement-breakpoint
CREATE TABLE "owners" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "owners_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "regulars" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"segment" text NOT NULL,
	"size" double precision NOT NULL,
	"visit_rate_per_week" double precision NOT NULL,
	"location_affinity" jsonb NOT NULL,
	"schedule_affinity" jsonb NOT NULL,
	"price_sensitivity" double precision NOT NULL,
	"loyalty_strength" double precision NOT NULL,
	"source" text NOT NULL,
	"last_updated" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "results" (
	"id" text PRIMARY KEY NOT NULL,
	"scenario_id" text NOT NULL,
	"calibration_snapshot_id" text NOT NULL,
	"seed" integer NOT NULL,
	"draws" integer NOT NULL,
	"input_snapshot" jsonb NOT NULL,
	"baseline_forecast" jsonb NOT NULL,
	"scenario_forecast" jsonb NOT NULL,
	"delta" jsonb NOT NULL,
	"by_segment" jsonb NOT NULL,
	"by_location" jsonb NOT NULL,
	"narrative" text,
	"assumptions" jsonb NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scenarios" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"name" text NOT NULL,
	"base_period_from" text NOT NULL,
	"base_period_to" text NOT NULL,
	"changes" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"result_id" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"created_at" text NOT NULL,
	"expires_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sign_in_links" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"created_at" text NOT NULL,
	"expires_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stops" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"truck_id" text NOT NULL,
	"location_id" text NOT NULL,
	"date" text NOT NULL,
	"start_time" text,
	"end_time" text,
	"utc_offset" text NOT NULL,
	"gross_sales_cents" integer,
	"transactions_count" integer,
	"temp_c" double precision,
	"precip_mm" double precision,
	"wind_kph" double precision,
	"condition" text,
	"weather_source" text,
	"event_flag" text DEFAULT 'none' NOT NULL,
	"event_note" text,
	"sold_out_at" text,
	"cancelled" boolean DEFAULT false NOT NULL,
	"cancel_reason" text,
	"notes" text,
	"create_hash" text NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "stops_sales_not_negative" CHECK ("stops"."gross_sales_cents" IS NULL OR "stops"."gross_sales_cents" >= 0),
	CONSTRAINT "stops_count_not_negative" CHECK ("stops"."transactions_count" IS NULL OR "stops"."transactions_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "trucks" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"name" text NOT NULL,
	"capacity_per_hour" integer,
	"active" boolean DEFAULT true NOT NULL,
	"create_hash" text NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "trucks_id_vendor" UNIQUE("id","vendor_id")
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text,
	"name" text NOT NULL,
	"timezone" text NOT NULL,
	"currency" text NOT NULL,
	"default_menu_currency" text NOT NULL,
	"commissary_address" text,
	"create_hash" text NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"stop_id" text NOT NULL,
	"customer_key" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"timestamp" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weather_cache" (
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"date" text NOT NULL,
	"timezone" text NOT NULL,
	"hours" jsonb NOT NULL,
	"fetched_at" text NOT NULL,
	CONSTRAINT "weather_cache_lat_lng_date_timezone_pk" PRIMARY KEY("lat","lng","date","timezone")
);
--> statement-breakpoint
ALTER TABLE "calibration_records" ADD CONSTRAINT "calibration_records_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regulars" ADD CONSTRAINT "regulars_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "results" ADD CONSTRAINT "results_scenario_id_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."scenarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "results" ADD CONSTRAINT "results_calibration_snapshot_id_calibration_records_id_fk" FOREIGN KEY ("calibration_snapshot_id") REFERENCES "public"."calibration_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scenarios" ADD CONSTRAINT "scenarios_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scenarios" ADD CONSTRAINT "scenarios_result_id_results_id_fk" FOREIGN KEY ("result_id") REFERENCES "public"."results"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_owner_id_owners_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."owners"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stops" ADD CONSTRAINT "stops_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stops" ADD CONSTRAINT "stops_truck_id_vendor_id_trucks_id_vendor_id_fk" FOREIGN KEY ("truck_id","vendor_id") REFERENCES "public"."trucks"("id","vendor_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stops" ADD CONSTRAINT "stops_location_id_vendor_id_locations_id_vendor_id_fk" FOREIGN KEY ("location_id","vendor_id") REFERENCES "public"."locations"("id","vendor_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trucks" ADD CONSTRAINT "trucks_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_owner_id_owners_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."owners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_stop_id_stops_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calibration_vendor" ON "calibration_records" USING btree ("vendor_id","run_at");--> statement-breakpoint
CREATE INDEX "regulars_vendor" ON "regulars" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "results_scenario" ON "results" USING btree ("scenario_id");--> statement-breakpoint
CREATE INDEX "scenarios_vendor" ON "scenarios" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "sign_in_links_email" ON "sign_in_links" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "stops_natural_key" ON "stops" USING btree ("truck_id","location_id","date","start_time") WHERE start_time IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "stops_natural_key_no_time" ON "stops" USING btree ("truck_id","location_id","date") WHERE start_time IS NULL;--> statement-breakpoint
CREATE INDEX "stops_vendor_date" ON "stops" USING btree ("vendor_id","date");--> statement-breakpoint
CREATE INDEX "vendors_owner" ON "vendors" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "visits_stop" ON "visits" USING btree ("stop_id");