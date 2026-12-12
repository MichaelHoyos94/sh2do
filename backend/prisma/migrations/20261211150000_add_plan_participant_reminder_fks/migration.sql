-- CreateIndex
CREATE UNIQUE INDEX `uq_reminder_settings_participant_slot` ON `reminder_settings`(`plan_participant_id`, `slot`);

-- AddForeignKey
ALTER TABLE `reminder_settings` ADD CONSTRAINT `reminder_settings_plan_participant_id_fkey` FOREIGN KEY (`plan_participant_id`) REFERENCES `plan_participants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `scheduled_reminders` ADD CONSTRAINT `scheduled_reminders_plan_participant_id_fkey` FOREIGN KEY (`plan_participant_id`) REFERENCES `plan_participants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
