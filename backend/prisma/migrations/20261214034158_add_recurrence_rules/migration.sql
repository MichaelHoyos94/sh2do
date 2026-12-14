-- CreateTable
CREATE TABLE `recurrence_rules` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `task_id` INTEGER NOT NULL,
    `frequency` ENUM('daily', 'weekly', 'monthly') NOT NULL,
    `starts_on` DATE NOT NULL,
    `ends_before` DATE NULL,
    `anchor_day_of_month` TINYINT NULL,
    `time_of_day` TIME(0) NULL,
    `timezone` VARCHAR(64) NOT NULL,
    `title_override` VARCHAR(200) NULL,
    `description_override` TEXT NULL,
    `priority_override` ENUM('low', 'medium', 'high') NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_rules_task_dates`(`task_id`, `starts_on`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `recurrence_rules` ADD CONSTRAINT `recurrence_rules_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_occurrences` ADD CONSTRAINT `task_occurrences_recurrence_rule_id_fkey` FOREIGN KEY (`recurrence_rule_id`) REFERENCES `recurrence_rules`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
