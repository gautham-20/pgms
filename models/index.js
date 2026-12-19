const { DataTypes } = require("sequelize");
const sequelize = require("../config/db");

// PG details
const PG = sequelize.define("pg", {
  name: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  address: DataTypes.TEXT,
  food_charge: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    defaultValue: 2000,
    validate: { min: 0 },
  },
  food_type: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: "optional",
    validate: { isIn: [["none", "mandatory", "optional"]] },
  },
});

// Room details
const Room = sequelize.define("room", {
  room_number: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  capacity: {
    type: DataTypes.INTEGER,
    validate: { min: 1, max: 4 },
  },
  rent: {
    type: DataTypes.DECIMAL(10, 2),
    validate: { min: 0 },
  },
});

// All user accounts
const User = sequelize.define("user", {
  name: DataTypes.STRING,
  email: {
    type: DataTypes.STRING,
    unique: true,
    allowNull: false,
  },
  password: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  role: DataTypes.ENUM("owner", "warden", "resident"),
  status: {
    type: DataTypes.ENUM("pending", "approved", "rejected", "inactive"),
    defaultValue: "pending",
  },
  food_opted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  token_version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  joined_on: DataTypes.DATEONLY,
  vacating_date: DataTypes.DATEONLY,
  vacating_status: DataTypes.STRING,
});

// Maintenance complaints (shown on the common dashboard)
const Allocation = sequelize.define("allocation", {
  check_in: { type: DataTypes.DATEONLY, allowNull: false },
  check_out: DataTypes.DATEONLY,
});

const Complaint = sequelize.define("complaint", {
  visibility: {
    type: DataTypes.STRING(10),
    allowNull: false,
    defaultValue: "public",
    validate: { isIn: [["public", "private"]] },
  },
  category: {
    type: DataTypes.STRING(80),
    allowNull: false,
    defaultValue: "Other",
  },
  image_public_id: DataTypes.STRING,
  image_format: DataTypes.STRING(10),
  title: DataTypes.STRING,
  description: DataTypes.TEXT,
  status: {
    type: DataTypes.ENUM(
      "Reported",
      "In Progress",
      "Awaiting Confirmation",
      "Fixed",
    ),
    defaultValue: "Reported",
  },
  closure_reason: DataTypes.TEXT,
  status_changed_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  escalated: { type: DataTypes.BOOLEAN, defaultValue: false },
});

// One like per user per complaint ("I am also facing this issue")
const ComplaintLike = sequelize.define(
  "complaint_like",
  {
    // user_id and complaint_id are added by the relationships below
  },
  {
    indexes: [{ unique: true, fields: ["complaint_id", "user_id"] }],
  },
);

// Food menu
const Menu = sequelize.define("menu", {
  day: DataTypes.STRING,
  breakfast: DataTypes.STRING,
  lunch: DataTypes.STRING,
  dinner: DataTypes.STRING,
});

// Weekly food feedback
const Feedback = sequelize.define("feedback", {
  rating: {
    type: DataTypes.INTEGER,
    validate: { min: 1, max: 5 },
  },
  comment: DataTypes.TEXT,
  week: DataTypes.DATEONLY,
});

// PG announcements
const Announcement = sequelize.define("announcement", {
  message: DataTypes.TEXT,
});

// User notifications
const Notification = sequelize.define("notification", {
  message: DataTypes.TEXT,
  event_key: { type: DataTypes.STRING, unique: true },
  is_read: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
});

const PushSubscription = sequelize.define("push_subscription", {
  endpoint: { type: DataTypes.TEXT, allowNull: false, unique: true },
  p256dh: { type: DataTypes.TEXT, allowNull: false },
  auth: { type: DataTypes.TEXT, allowNull: false },
});

// A bill captures the rent when it is issued; later rent changes do not rewrite history.
const RentBill = sequelize.define("rent_bill", {
  month: { type: DataTypes.STRING(7), allowNull: false },
  room_rent: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  food_charge: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  total: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  monthly_room_rate: DataTypes.DECIMAL(10, 2),
  monthly_food_rate: DataTypes.DECIMAL(10, 2),
  original_room_rent: DataTypes.DECIMAL(10, 2),
  original_food_charge: DataTypes.DECIMAL(10, 2),
  billing_end: DataTypes.DATEONLY,
  refund_amount: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    defaultValue: 0,
  },
  refund_reference: DataTypes.STRING(150),
  refunded_at: DataTypes.DATE,
  refunded_by: DataTypes.INTEGER,
  // 'paid' is retained for bills marked paid by earlier project versions.
  status: {
    type: DataTypes.ENUM(
      "pending",
      "paid",
      "collected",
      "verified",
      "disputed",
    ),
    allowNull: false,
    defaultValue: "pending",
  },
  due_date: DataTypes.DATEONLY,
  paid_at: DataTypes.DATE,
});

// Each collection attempt remains in the database, including rejected ones.
const RentCollection = sequelize.define("rent_collection", {
  amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  method: {
    type: DataTypes.ENUM("cash", "upi", "bank_transfer"),
    allowNull: false,
  },
  reference: DataTypes.STRING(150),
  status: {
    type: DataTypes.ENUM("collected", "verified", "rejected"),
    allowNull: false,
    defaultValue: "collected",
  },
  collected_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
  verified_at: DataTypes.DATE,
  rejected_at: DataTypes.DATE,
  rejection_reason: DataTypes.TEXT,
});

// Daily meal skipping (one record per resident per date)
const FoodSkipping = sequelize.define(
  "food_skipping",
  {
    date: { type: DataTypes.DATEONLY, allowNull: false },
    breakfast: { type: DataTypes.BOOLEAN, defaultValue: false },
    lunch: { type: DataTypes.BOOLEAN, defaultValue: false },
    dinner: { type: DataTypes.BOOLEAN, defaultValue: false },
  },
  { indexes: [{ unique: true, fields: ["user_id", "date"] }] },
);
FoodSkipping.belongsTo(User, { foreignKey: "user_id" });
FoodSkipping.belongsTo(PG, { foreignKey: "pg_id" });

// Database relationships
// Break the PG <-> User sync cycle. The owner FK is added after sync in migrate.js.
PG.belongsTo(User, { foreignKey: "owner_id", as: "owner", constraints: false });

PG.hasMany(Room, { foreignKey: "pg_id" });
Room.belongsTo(PG, { foreignKey: "pg_id" });

PG.hasMany(User, { foreignKey: "pg_id" });
User.belongsTo(PG, { foreignKey: "pg_id" });

Room.hasMany(User, { foreignKey: "room_id" });
User.belongsTo(Room, { foreignKey: "room_id" });

Allocation.belongsTo(User, { foreignKey: "user_id" });
Allocation.belongsTo(Room, { foreignKey: "room_id" });
Allocation.belongsTo(PG, { foreignKey: "pg_id" });

Complaint.belongsTo(User, { foreignKey: "user_id" });
Complaint.belongsTo(PG, { foreignKey: "pg_id" });
Complaint.hasMany(ComplaintLike, { foreignKey: "complaint_id", as: "likes" });

ComplaintLike.belongsTo(Complaint, { foreignKey: "complaint_id" });
ComplaintLike.belongsTo(User, { foreignKey: "user_id" });

Menu.belongsTo(PG, { foreignKey: "pg_id" });

Feedback.belongsTo(User, { foreignKey: "user_id" });
Feedback.belongsTo(PG, { foreignKey: "pg_id" });

Announcement.belongsTo(PG, { foreignKey: "pg_id" });

Notification.belongsTo(User, { foreignKey: "user_id" });
PushSubscription.belongsTo(User, { foreignKey: "user_id" });
RentBill.belongsTo(User, { foreignKey: "user_id" });
RentBill.belongsTo(PG, { foreignKey: "pg_id" });
RentBill.hasMany(RentCollection, { foreignKey: "bill_id", as: "collections" });
RentCollection.belongsTo(RentBill, { foreignKey: "bill_id" });
RentCollection.belongsTo(User, { foreignKey: "collected_by", as: "collector" });
RentCollection.belongsTo(User, { foreignKey: "verified_by", as: "verifier" });

// Browser alerts are scheduled after commit; failed transactions send nothing.
function queuePush(notification, options) {
  const deliver = () =>
    require("../services/push")
      .deliver(notification.user_id, notification.message)
      .catch((error) => console.error("Push:", error.message));
  if (options.transaction) options.transaction.afterCommit(deliver);
  else setImmediate(deliver);
}
Notification.addHook("afterCreate", queuePush);
Notification.addHook("afterBulkCreate", (notifications, options) => {
  for (const notification of notifications) queuePush(notification, options);
});

module.exports = {
  PG,
  Allocation,
  Room,
  User,
  Complaint,
  ComplaintLike,
  Menu,
  Feedback,
  Announcement,
  Notification,
  FoodSkipping,
  PushSubscription,
  RentBill,
  RentCollection,
};
