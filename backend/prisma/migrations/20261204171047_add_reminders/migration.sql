-- CreateTable
CREATE TABLE `reminder_settings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `task_id` INTEGER NULL,
    `task_occurrence_id` INTEGER NULL,
    `plan_participant_id` INTEGER NULL,
    `slot` TINYINT NOT NULL,
    `minutes_before` INTEGER NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `idx_reminder_settings_user`(`user_id`),
    INDEX `idx_reminder_settings_task`(`task_id`),
    INDEX `idx_reminder_settings_occ`(`task_occurrence_id`),
    INDEX `idx_reminder_settings_part`(`plan_participant_id`),
    UNIQUE INDEX `uq_reminder_settings_task_slot`(`task_id`, `slot`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `scheduled_reminders` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `reminder_setting_id` INTEGER NOT NULL,
    `task_occurrence_id` INTEGER NULL,
    `plan_participant_id` INTEGER NULL,
    `fire_at_utc` DATETIME(3) NOT NULL,
    `status` ENUM('pending', 'processing', 'sent', 'cancelled', 'failed') NOT NULL DEFAULT 'pending',
    `dedupe_key` VARCHAR(160) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_attempt_at` DATETIME(3) NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `scheduled_reminders_dedupe_key_key`(`dedupe_key`),
    INDEX `idx_scheduled_status_time`(`status`, `fire_at_utc`),
    INDEX `idx_scheduled_occurrence`(`task_occurrence_id`),
    INDEX `idx_scheduled_participant`(`plan_participant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `reminder_settings` ADD CONSTRAINT `reminder_settings_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminder_settings` ADD CONSTRAINT `reminder_settings_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminder_settings` ADD CONSTRAINT `reminder_settings_task_occurrence_id_fkey` FOREIGN KEY (`task_occurrence_id`) REFERENCES `task_occurrences`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `scheduled_reminders` ADD CONSTRAINT `scheduled_reminders_reminder_setting_id_fkey` FOREIGN KEY (`reminder_setting_id`) REFERENCES `reminder_settings`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `scheduled_reminders` ADD CONSTRAINT `scheduled_reminders_task_occurrence_id_fkey` FOREIGN KEY (`task_occurrence_id`) REFERENCES `task_occurrences`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
