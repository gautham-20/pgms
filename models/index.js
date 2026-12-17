const { DataTypes } = require("sequelize");
const sequelize = require("../config/db");

// PG details
const PG = sequelize.define("pg", {
    name: {
        type: DataTypes.STRING,
        allowNull: false
    },
    address: DataTypes.TEXT,
    food_type: { type: DataTypes.STRING, allowNull: false, defaultValue: "optional", validate: { isIn: [["none", "mandatory", "optional"]] } }
});

// Room details
const Room = sequelize.define("room", {
    room_number: {
        type: DataTypes.STRING,
        allowNull: false
    },
    capacity: {
        type: DataTypes.INTEGER,
        validate: { min: 1, max: 4 }
    },
    rent: {
        type: DataTypes.DECIMAL(10, 2),
        validate: { min: 0 }
    }
});

// All user accounts
const User = sequelize.define("user", {
    name: DataTypes.STRING,
    email: {
        type: DataTypes.STRING,
        unique: true,
        allowNull: false
    },
    password: {
        type: DataTypes.STRING,
        allowNull: false
    },
    role: DataTypes.ENUM("owner", "warden", "resident"),
    status: {
        type: DataTypes.ENUM("pending", "approved", "rejected", "inactive"),
        defaultValue: "pending"
    },
    food_opted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    vacating_date: DataTypes.DATEONLY,
    vacating_status: DataTypes.STRING
});

// Maintenance complaints (shown on the common dashboard)
const Complaint = sequelize.define("complaint", {
    title: DataTypes.STRING,
    description: DataTypes.TEXT,
    status: {
        type: DataTypes.ENUM("Reported", "In Progress", "Awaiting Confirmation", "Fixed"),
        defaultValue: "Reported"
    },
    status_changed_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    escalated: { type: DataTypes.BOOLEAN, defaultValue: false }
});

// One like per user per complaint ("I am also facing this issue")
const ComplaintLike = sequelize.define("complaint_like", {
    // user_id and complaint_id are added by the relationships below
}, {
    indexes: [
        { unique: true, fields: ["complaint_id", "user_id"] }
    ]
});

// Food menu
const Menu = sequelize.define("menu", {
    day: DataTypes.STRING,
    breakfast: DataTypes.STRING,
    lunch: DataTypes.STRING,
    dinner: DataTypes.STRING
});

// Weekly food feedback
const Feedback = sequelize.define("feedback", {
    rating: {
        type: DataTypes.INTEGER,
        validate: { min: 1, max: 5 }
    },
    comment: DataTypes.TEXT,
    week: DataTypes.DATEONLY
});

// PG announcements
const Announcement = sequelize.define("announcement", {
    message: DataTypes.TEXT
});

// User notifications
const Notification = sequelize.define("notification", {
    message: DataTypes.TEXT,
    event_key: { type: DataTypes.STRING, unique: true },
    is_read: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    }
});

// Daily meal skipping (one record per resident per date)
const FoodSkipping = sequelize.define("food_skipping", {
    date: { type: DataTypes.DATEONLY, allowNull: false },
    breakfast: { type: DataTypes.BOOLEAN, defaultValue: false },
    lunch: { type: DataTypes.BOOLEAN, defaultValue: false },
    dinner: { type: DataTypes.BOOLEAN, defaultValue: false }
}, { indexes: [{ unique: true, fields: ["user_id", "date"] }] });
FoodSkipping.belongsTo(User, { foreignKey: "user_id" });
FoodSkipping.belongsTo(PG, { foreignKey: "pg_id" });

// Database relationships
PG.belongsTo(User, { foreignKey: "owner_id", as: "owner" });

PG.hasMany(Room, { foreignKey: "pg_id" });
Room.belongsTo(PG, { foreignKey: "pg_id" });

PG.hasMany(User, { foreignKey: "pg_id" });
User.belongsTo(PG, { foreignKey: "pg_id" });

Room.hasMany(User, { foreignKey: "room_id" });
User.belongsTo(Room, { foreignKey: "room_id" });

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

module.exports = {
    PG,
    Room,
    User,
    Complaint,
    ComplaintLike,
    Menu,
    Feedback,
    Announcement,
    Notification, FoodSkipping
};
