CREATE TABLE `compat_rules` (
	`kind` text NOT NULL,
	`target` text NOT NULL,
	`chemistry` text NOT NULL,
	`score` integer NOT NULL,
	`note` text,
	`is_custom` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`kind`, `target`, `chemistry`)
);
--> statement-breakpoint
CREATE TABLE `datasheet_chunks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product_id` text NOT NULL,
	`idx` integer NOT NULL,
	`text` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `datasheet_chunks_product_idx` ON `datasheet_chunks` (`product_id`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`brand` text NOT NULL,
	`name` text NOT NULL,
	`product_line` text,
	`code` text,
	`category` text NOT NULL,
	`chemistry` text NOT NULL,
	`interior` integer NOT NULL,
	`exterior` integer NOT NULL,
	`sheens` text NOT NULL,
	`price_per_gallon` real,
	`coverage_sqft_per_gal` real,
	`volume_solids_pct` real,
	`voc_g_l` real,
	`min_app_temp_c` real,
	`max_app_temp_c` real,
	`recoat_hours` real,
	`features` text NOT NULL,
	`ratings` text NOT NULL,
	`approved_substrates` text NOT NULL,
	`notes` text,
	`datasheet_url` text,
	`datasheet_file` text,
	`datasheet_text` text,
	`is_sample` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
