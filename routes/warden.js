const express = require("express");
const auth = require("../middleware/auth");

const {
    User, PG, Room, Complaint, Menu, FoodSkipping,
    Feedback, Announcement, Notification
} = require("../models");

const router = express.Router();
const foodAccess = require("../middleware/food");
const sequelize = require("../config/db");

router.use(auth("warden"));

// View residents
router.get("/residents", async function (req, res) {
    const residents = await User.findAll({
        where: {
            pg_id: req.user.pg_id,
            role: "resident"
        },
        attributes: { exclude: ["password"] }
    });

    res.json(residents);
});

// Change food preference for an approved resident of this PG only.
router.patch("/residents/:id/food", async function (req, res) {
    const { food_opted } = req.body;
    if (typeof food_opted !== "boolean") return res.status(400).json({ message: "Choose With Food or Without Food" });
    const pg = await PG.findByPk(req.user.pg_id);
    if (!pg || pg.food_type !== "optional") return res.status(409).json({ message: "Food preference can only change in an optional-food PG" });
    const resident = await User.findOne({ where: { id: req.params.id, pg_id: req.user.pg_id, role: "resident", status: "approved" } });
    if (!resident) return res.status(404).json({ message: "Resident not found" });
    await sequelize.transaction(async transaction => {
        await resident.update({ food_opted }, { transaction });
        // Remove current/future skipping choices when unsubscribing; preserve history.
        if (!food_opted) await FoodSkipping.destroy({ where: { user_id: resident.id, pg_id: pg.id, date: { [require("sequelize").Op.gte]: require("../services/food").schedule().today } }, transaction });
        await Notification.create({ user_id: resident.id, message: "Food preference changed to " + (food_opted ? "With Food (+ Rs. 2000/month)" : "Without Food") }, { transaction });
    });
    res.json({ message: "Food preference updated" });
});

// View rooms
router.get("/rooms", async function (req, res) {
    const rooms = await Room.findAll({
        where: { pg_id: req.user.pg_id }
    });

    res.json(rooms);
});

// Approve resident and allocate room
router.patch("/residents/:id", async function (req, res) {
    const { room_id, status } = req.body;

    const resident = await User.findOne({
        where: {
            id: req.params.id,
            pg_id: req.user.pg_id,
            role: "resident",
            status: "pending"
        }
    });

    if (!resident) {
        return res.status(404).json({
            message: "Pending resident not found"
        });
    }

    if (status === "approved") {
        const room = await Room.findOne({
            where: {
                id: room_id,
                pg_id: req.user.pg_id
            }
        });

        if (!room) {
            return res.status(404).json({
                message: "Room not found"
            });
        }

        const occupied = await User.count({
            where: {
                room_id: room.id,
                role: "resident",
                status: "approved"
            }
        });

        if (occupied >= room.capacity) {
            return res.status(400).json({
                message: "Room is full"
            });
        }

        await resident.update({
            status: "approved",
            room_id: room.id
        });

    } else if (status === "rejected") {
        await resident.update({
            status: "rejected"
        });

    } else {
        return res.status(400).json({
            message: "Invalid status"
        });
    }

    await Notification.create({
        user_id: resident.id,
        message: "Your registration is " + status
    });

    res.json({ message: "Resident status updated" });
});

// View complaints
router.get("/complaints", async function (req, res) {
    const complaints = await Complaint.findAll({
        where: { pg_id: req.user.pg_id }
    });

    res.json(complaints);
});

// Update complaint status
router.patch("/complaints/:id", async function (req, res) {
    const { status } = req.body;

    if (!["Reported", "In Progress", "Fixed"].includes(status)) {
        return res.status(400).json({
            message: "Invalid status"
        });
    }

    const complaint = await Complaint.findOne({
        where: {
            id: req.params.id,
            pg_id: req.user.pg_id
        }
    });

    if (!complaint) {
        return res.status(404).json({
            message: "Complaint not found"
        });
    }

    const next = status === "Fixed" ? "Awaiting Confirmation" : status;
    if (!((complaint.status === "Reported" && next === "In Progress") ||
          (complaint.status === "In Progress" && next === "Awaiting Confirmation"))) {
        return res.status(409).json({ message: "Invalid status transition" });
    }
    await require("../services/complaints").transition(complaint, next);

    res.json({ message: "Complaint updated" });
});

// Create or update food menu
router.post("/menus", foodAccess, async function (req, res) {
    const { day, breakfast, lunch, dinner } = req.body;

    if (!["Monday", "Tuesday", "Wednesday", "Thursday",
        "Friday", "Saturday", "Sunday"].includes(day)
        || !breakfast || !lunch || !dinner) {
        return res.status(400).json({
            message: "Invalid menu details"
        });
    }

    const [menu] = await Menu.findOrCreate({
        where: {
            pg_id: req.user.pg_id,
            day: day
        },
        defaults: {
            breakfast: breakfast,
            lunch: lunch,
            dinner: dinner
        }
    });

    await menu.update({
        breakfast: breakfast,
        lunch: lunch,
        dinner: dinner
    });

    const pg = await PG.findByPk(req.user.pg_id);
    const residents = await User.findAll({ where: { pg_id: req.user.pg_id, role: "resident", status: "approved", ...(pg.food_type === "optional" ? { food_opted: true } : {}) } });
    await Notification.bulkCreate(residents.map(r => ({ user_id: r.id, message: "Food menu updated for " + day })));
    res.json({ message: "Menu saved" });
});

// View food menus
router.get("/menus", foodAccess, async function (req, res) {
    const menus = await Menu.findAll({
        where: { pg_id: req.user.pg_id }
    });

    res.json(menus);
});

// View food feedback
router.get("/feedbacks", foodAccess, async function (req, res) {
    const feedbacks = await Feedback.findAll({
        where: { pg_id: req.user.pg_id }
    });

    res.json(feedbacks);
});

// Publish announcement
router.post("/announcements", async function (req, res) {
    const { message } = req.body;

    if (!message || !message.trim()) {
        return res.status(400).json({
            message: "Announcement required"
        });
    }

    await Announcement.create({
        pg_id: req.user.pg_id,
        message: message
    });

    const residents = await User.findAll({
        where: {
            pg_id: req.user.pg_id,
            role: "resident",
            status: "approved"
        }
    });

    const notifications = residents.map(function (resident) {
        return {
            user_id: resident.id,
            message: message
        };
    });

    await Notification.bulkCreate(notifications);

    res.status(201).json({
        message: "Announcement published"
    });
});

// Approve or reject vacating request
router.patch("/vacating/:id", async function (req, res) {
    const { status } = req.body;

    const resident = await User.findOne({
        where: {
            id: req.params.id,
            pg_id: req.user.pg_id,
            role: "resident",
            status: "approved",
            vacating_status: "pending"
        }
    });

    if (!resident) {
        return res.status(404).json({
            message: "Vacating request not found"
        });
    }

    if (!["approved", "rejected"].includes(status)) {
        return res.status(400).json({
            message: "Invalid status"
        });
    }

    await resident.update({
        vacating_status: status
    });

    await Notification.create({
        user_id: resident.id,
        message: "Vacating request " + status
    });

    res.json({ message: "Vacating request updated" });
});

// Complete checkout after resident leaves
router.patch("/checkout/:id", async function (req, res) {
    const resident = await User.findOne({
        where: {
            id: req.params.id,
            pg_id: req.user.pg_id,
            role: "resident",
            status: "approved",
            vacating_status: "approved"
        }
    });

    if (!resident) {
        return res.status(404).json({
            message: "Approved vacating request not found"
        });
    }

    await resident.update({
        status: "inactive",
        room_id: null,
        vacating_status: "completed"
    });

    res.json({ message: "Checkout completed" });
});

module.exports = router;