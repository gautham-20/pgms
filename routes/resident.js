const express = require("express");
const auth = require("../middleware/auth");

const {
    User, PG, Room, Complaint,
    Menu, Feedback, Announcement, Notification
} = require("../models");

const router = express.Router();

router.use(auth("resident"));

// View profile and room details
router.get("/profile", async function (req, res) {
    const user = await User.findByPk(req.user.id, {
        attributes: { exclude: ["password", "token_version"] },
        include: [PG, Room]
    });

    res.json(user);
});

// Register complaint
router.post("/complaints", async function (req, res) {
    const { title, description } = req.body;

    if (!title || !description) {
        return res.status(400).json({
            message: "Complaint details required"
        });
    }

    const complaint = await Complaint.create({
        user_id: req.user.id,
        pg_id: req.user.pg_id,
        title: title,
        description: description
    });

    const warden = await User.findOne({
        where: {
            pg_id: req.user.pg_id,
            role: "warden",
            status: "approved"
        }
    });

    if (warden) {
        await Notification.create({
            user_id: warden.id,
            message: "New complaint: " + title
        });
    }

    res.status(201).json(complaint);
});

// View own complaints
router.get("/complaints", async function (req, res) {
    const complaints = await Complaint.findAll({
        where: { user_id: req.user.id }
    });

    res.json(complaints);
});

// Delete own reported complaint
router.delete("/complaints/:id", async function (req, res) {
    const deleted = await Complaint.destroy({
        where: {
            id: req.params.id,
            user_id: req.user.id,
            status: "Reported"
        }
    });

    if (!deleted) {
        return res.status(404).json({
            message: "Complaint cannot be deleted"
        });
    }

    res.json({ message: "Complaint deleted" });
});

// Only the original reporter can verify the warden's repair.
router.patch("/complaints/:id/confirm", async function (req, res) {
    const complaint = await Complaint.findOne({ where: { id: req.params.id, user_id: req.user.id, pg_id: req.user.pg_id } });
    if (!complaint) return res.status(404).json({ message: "Complaint not found" });
    if (complaint.status !== "Awaiting Confirmation") return res.status(409).json({ message: "Not awaiting confirmation" });
    if (typeof req.body.fixed !== "boolean") return res.status(400).json({ message: "Select Fixed or Not Fixed" });
    await require("../services/complaints").transition(complaint, req.body.fixed ? "Fixed" : "In Progress", !req.body.fixed);
    res.json({ message: req.body.fixed ? "Complaint closed" : "Complaint reopened" });
});

// View food menu
router.get("/menus", require("../middleware/food"), async function (req, res) {
    const menus = await Menu.findAll({
        where: { pg_id: req.user.pg_id }
    });

    res.json(menus);
});

// Submit weekly food feedback
router.post("/feedbacks", require("../middleware/food"), async function (req, res) {
    const { rating, comment } = req.body;

    if (![1, 2, 3, 4, 5].includes(Number(rating))) {
        return res.status(400).json({
            message: "Rating must be between 1 and 5"
        });
    }

    // Get current Monday using Indian time
    const today = new Date(Date.now() + 330 * 60 * 1000);
    const day = today.getUTCDay();

    today.setUTCDate(
        today.getUTCDate() - ((day + 6) % 7)
    );

    const week = today.toISOString().slice(0, 10);

    const existing = await Feedback.findOne({
        where: {
            user_id: req.user.id,
            week: week
        }
    });

    if (existing) {
        return res.status(409).json({
            message: "Feedback already submitted this week"
        });
    }

    await Feedback.create({
        user_id: req.user.id,
        pg_id: req.user.pg_id,
        rating: rating,
        comment: comment,
        week: week
    });

    const warden = await User.findOne({ where: { pg_id: req.user.pg_id, role: "warden", status: "approved" } });
    if (warden) await Notification.create({ user_id: warden.id, message: "New weekly food feedback received" });

    res.status(201).json({
        message: "Feedback submitted"
    });
});

// View own feedback
router.get("/feedbacks", require("../middleware/food"), async function (req, res) {
    const feedbacks = await Feedback.findAll({
        where: { user_id: req.user.id }
    });

    res.json(feedbacks);
});

// View announcements
router.get("/announcements", async function (req, res) {
    const announcements = await Announcement.findAll({
        where: { pg_id: req.user.pg_id },
        order: [["createdAt", "DESC"]]
    });

    res.json(announcements);
});

// Request to vacate
router.post("/vacating", async function (req, res) {
    const { date } = req.body;

    const today = new Date(
        Date.now() + 330 * 60 * 1000
    ).toISOString().slice(0, 10);

    const parsed = new Date(typeof date === "string" ? date : "");

    if (!date || typeof date !== "string"
        || !/^\d{4}-\d{2}-\d{2}$/.test(date)
        || isNaN(parsed.getTime())
        || parsed.toISOString().slice(0, 10) !== date
        || date < today) {
        return res.status(400).json({
            message: "Select a valid vacating date (today or later)"
        });
    }

    if (["pending", "approved"].includes(
        req.user.vacating_status
    )) {
        return res.status(409).json({
            message: "Vacating request already exists"
        });
    }

    await req.user.update({
        vacating_date: date,
        vacating_status: "pending"
    });

    const warden = await User.findOne({
        where: {
            pg_id: req.user.pg_id,
            role: "warden",
            status: "approved"
        }
    });

    if (warden) {
        await Notification.create({
            user_id: warden.id,
            message: req.user.name + " requested to vacate"
        });
    }

    res.json({
        message: "Vacating request submitted"
    });
});

module.exports = router;