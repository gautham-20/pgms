const sequelize = require("../config/db");
async function migrate() {
  await sequelize.query(`DO $$ BEGIN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint c
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
            WHERE c.conrelid = 'pgs'::regclass AND c.contype = 'f' AND a.attname = 'owner_id'
        ) THEN
            ALTER TABLE pgs ADD CONSTRAINT pgs_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id);
        END IF;
    END $$`);
  await sequelize.query(
    'ALTER TABLE "pgs" ADD COLUMN IF NOT EXISTS "food_type" VARCHAR(255) NOT NULL DEFAULT \'optional\'',
  );
  await sequelize.query(
    'ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "food_opted" BOOLEAN NOT NULL DEFAULT TRUE',
  );
  await sequelize.query(
    "ALTER TABLE pgs ADD COLUMN IF NOT EXISTS food_charge DECIMAL(10,2) NOT NULL DEFAULT 2000",
  );
  await sequelize.query(
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS joined_on DATE",
  );
  await sequelize.query(
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0",
  );
  await sequelize.query(
    "ALTER TABLE complaints ADD COLUMN IF NOT EXISTS closure_reason TEXT",
  );
  await sequelize.query(
    "ALTER TABLE complaints ADD COLUMN IF NOT EXISTS visibility VARCHAR(10) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private'))",
  );
  await sequelize.query(
    "ALTER TABLE complaints ADD COLUMN IF NOT EXISTS category VARCHAR(80) NOT NULL DEFAULT 'Other'",
  );
  await sequelize.query(
    "ALTER TABLE complaints ADD COLUMN IF NOT EXISTS image_public_id VARCHAR(255)",
  );
  await sequelize.query(
    "ALTER TABLE complaints ADD COLUMN IF NOT EXISTS image_format VARCHAR(10)",
  );
  await sequelize.query(
    "ALTER TABLE rent_bills ADD COLUMN IF NOT EXISTS due_date DATE",
  );
  for (const [column, type] of Object.entries({
    monthly_room_rate: "DECIMAL(10,2)",
    monthly_food_rate: "DECIMAL(10,2)",
    original_room_rent: "DECIMAL(10,2)",
    original_food_charge: "DECIMAL(10,2)",
    billing_end: "DATE",
    refund_amount: "DECIMAL(10,2) NOT NULL DEFAULT 0",
    refund_reference: "VARCHAR(150)",
    refunded_at: "TIMESTAMPTZ",
    refunded_by: "INTEGER",
  }))
    await sequelize.query(
      "ALTER TABLE rent_bills ADD COLUMN IF NOT EXISTS " + column + " " + type,
    );

  await sequelize.query(
    "UPDATE rent_bills SET due_date = (to_date(month || '-01', 'YYYY-MM-DD') + interval '1 month - 1 day')::date WHERE due_date IS NULL",
  );
  await sequelize.query(
    "CREATE UNIQUE INDEX IF NOT EXISTS one_open_allocation_per_user ON allocations (user_id) WHERE check_out IS NULL",
  );
  await sequelize.query(
    "INSERT INTO allocations (user_id, room_id, pg_id, check_in, \"createdAt\", \"updatedAt\") SELECT id, room_id, pg_id, COALESCE(joined_on, (now() AT TIME ZONE 'Asia/Kolkata')::date), now(), now() FROM users WHERE role='resident' AND status='approved' AND room_id IS NOT NULL ON CONFLICT DO NOTHING",
  );
  await sequelize.query(
    "CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique ON users (lower(email))",
  );
  // Existing installations: add only new columns, without dropping any data.
  await sequelize.query(
    "ALTER TYPE \"enum_complaints_status\" ADD VALUE IF NOT EXISTS 'Awaiting Confirmation'",
  );
  await sequelize.query(
    'ALTER TABLE "complaints" ADD COLUMN IF NOT EXISTS "status_changed_at" TIMESTAMPTZ',
  );
  await sequelize.query(
    'UPDATE "complaints" SET "status_changed_at" = "updatedAt" WHERE "status_changed_at" IS NULL',
  );
  await sequelize.query(
    'ALTER TABLE "complaints" ADD COLUMN IF NOT EXISTS "escalated" BOOLEAN DEFAULT FALSE',
  );
  await sequelize.query(
    'ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "event_key" VARCHAR(255)',
  );
  await sequelize.query(
    'CREATE UNIQUE INDEX IF NOT EXISTS notifications_event_key_unique ON "notifications" ("event_key")',
  );
  // Refuse ambiguous existing data instead of silently deleting it.
  const constraints = [
    [
      "warden",
      `SELECT pg_id FROM users WHERE role = 'warden' AND status = 'approved' GROUP BY pg_id HAVING COUNT(*) > 1`,
      `CREATE UNIQUE INDEX IF NOT EXISTS one_approved_warden_per_pg ON users (pg_id) WHERE role = 'warden' AND status = 'approved'`,
    ],
    [
      "weekly feedback",
      `SELECT user_id, week FROM feedbacks GROUP BY user_id, week HAVING COUNT(*) > 1`,
      `CREATE UNIQUE INDEX IF NOT EXISTS one_feedback_per_user_week ON feedbacks (user_id, week)`,
    ],
    [
      "room number",
      `SELECT pg_id, room_number FROM rooms GROUP BY pg_id, room_number HAVING COUNT(*) > 1`,
      `CREATE UNIQUE INDEX IF NOT EXISTS one_room_number_per_pg ON rooms (pg_id, room_number)`,
    ],
    [
      "menu day",
      `SELECT pg_id, day FROM menus GROUP BY pg_id, day HAVING COUNT(*) > 1`,
      `CREATE UNIQUE INDEX IF NOT EXISTS one_menu_day_per_pg ON menus (pg_id, day)`,
    ],
  ];
  for (const [label, check, index] of constraints) {
    const [duplicates] = await sequelize.query(check);
    if (duplicates.length)
      throw new Error(
        "Resolve duplicate " + label + " records before starting PGMS",
      );
    await sequelize.query(index);
  }
  await sequelize.query(
    "CREATE UNIQUE INDEX IF NOT EXISTS one_rent_bill_per_user_month ON rent_bills (user_id, month)",
  );
  // Preserve historical 'paid' bills; new bills follow collected -> verified.
  await sequelize.query(
    "ALTER TYPE \"enum_rent_bills_status\" ADD VALUE IF NOT EXISTS 'collected'",
  );
  await sequelize.query(
    "ALTER TYPE \"enum_rent_bills_status\" ADD VALUE IF NOT EXISTS 'verified'",
  );
  await sequelize.query(
    "ALTER TYPE \"enum_rent_bills_status\" ADD VALUE IF NOT EXISTS 'disputed'",
  );
  await sequelize.query(
    "CREATE UNIQUE INDEX IF NOT EXISTS one_open_rent_collection_per_bill ON rent_collections (bill_id) WHERE status = 'collected'",
  );
}
module.exports = migrate;
