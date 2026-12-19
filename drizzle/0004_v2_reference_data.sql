CREATE TABLE `climate_stations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`province` text NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`summary` text NOT NULL,
	`months` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `colors` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`brand` text NOT NULL,
	`number` text NOT NULL,
	`name` text NOT NULL,
	`hex` text,
	`lrv` real NOT NULL,
	`lrv_source` text,
	`peak_wall_temp_c` real,
	`vinyl_risk` text NOT NULL,
	`exterior` integer DEFAULT true NOT NULL,
	`search` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `colors_search_idx` ON `colors` (`search`);--> statement-breakpoint
CREATE TABLE `failure_modes` (
	`id` text PRIMARY KEY NOT NULL,
	`name_en` text NOT NULL,
	`name_fr` text,
	`symptoms` text,
	`causes` text,
	`prevention` text,
	`repair` text
);
--> statement-breakpoint
ALTER TABLE `products` ADD `test_results` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `rating_evidence` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `site_limits` text;