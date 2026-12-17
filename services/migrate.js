const sequelize = require("../config/db");
async function migrate() {
    await sequelize.query('ALTER TABLE "pgs" ADD COLUMN IF NOT EXISTS "food_type" VARCHAR(255) NOT NULL DEFAULT \'optional\'');
    await sequelize.query('ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "food_opted" BOOLEAN NOT NULL DEFAULT TRUE');
    // Existing installations: add only new columns, without dropping any data.
    await sequelize.query('ALTER TYPE "enum_complaints_status" ADD VALUE IF NOT EXISTS \'Awaiting Confirmation\'');
    await sequelize.query('ALTER TABLE "complaints" ADD COLUMN IF NOT EXISTS "status_changed_at" TIMESTAMPTZ');
    await sequelize.query('UPDATE "complaints" SET "status_changed_at" = "updatedAt" WHERE "status_changed_at" IS NULL');
    await sequelize.query('ALTER TABLE "complaints" ADD COLUMN IF NOT EXISTS "escalated" BOOLEAN DEFAULT FALSE');
    await sequelize.query('ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "event_key" VARCHAR(255)');
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS notifications_event_key_unique ON "notifications" ("event_key")');
}
module.exports = migrate;
