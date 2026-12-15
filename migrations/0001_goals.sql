CREATE TABLE IF NOT EXISTS `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`target_amount` integer NOT NULL,
	`saved_amount` integer DEFAULT 0 NOT NULL,
	`color` text NOT NULL,
	`deadline` text,
	`is_archived` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "goal_target_pos" CHECK("goals"."target_amount" > 0),
	CONSTRAINT "goal_saved_nonneg" CHECK("goals"."saved_amount" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `goals_user_idx` ON `goals` (`user_id`);