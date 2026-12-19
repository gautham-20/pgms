const express = require("express");
const auth = require("../middleware/auth");

const {
    User, PG, Room, Complaint,
    Menu, Feedback, Announcement, Notification
} = require("../models");

const router = express.Router();
const sequelize = require("../config/db");
const { validateComplaint, categories } = require("../services/complaint-policy");
const images = require("../services/complaint-images");

router.use(auth("resident"));

// View profile and room details
router.get("/profile", async function (req, res) {
    const user = await User.findByPk(req.user.id, {
        attributes: { exclude: ["password", "token_version"] },
        include: [PG, Room]
    });

    res.json(user);
});

// Publish the predefined categories from a single source.
router.get("/complaint-categories", (req, res) => res.json(categories));

// Register complaint (optional photo, stored as an authenticated Cloudinary asset).
router.post("/complaints", express.json({ limit: "7mb" }), async function (req, res) {
    const details = validateComplaint(req.body);
    if (details.error) return res.status(400).json({ message: details.error });
    if (!req.user.pg_id) return res.status(403).json({ message: "PG assignment required" });
    const photo = req.body.image ? await images.upload(req.body.image) : {};
    let complaint;
    try {
        complaint = await sequelize.transaction(async transaction => {
            const item = await Complaint.create({
                ...details, ...photo, user_id: req.user.id, pg_id: req.user.pg_id
            }, { transaction });
            const warden = await User.findOne({
                where: { pg_id: req.user.pg_id, role: "warden", status: "approved" }, transaction
            });
            const pg = await PG.findByPk(req.user.pg_id, { transaction });
            const ids = new Set([warden?.id, pg?.owner_id].filter(Boolean));
            await Notification.bulkCreate([...ids].map(user_id => ({
                user_id, message: "New " + details.visibility + " complaint: " + details.title
            })), { transaction });
            return item;
        });
    } catch (error) {
        if (photo.image_public_id) await images.remove(photo.image_public_id).catch(() => console.error("Complaint photo cleanup failed"));
        throw error;
    }
    res.status(201).json(complaint);
});

// View own complaints
router.get("/complaints", async function (req, res) {
    res.set("Cache-Control", "private, no-store");
    const complaints = await Complaint.findAll({
        where: { user_id: req.user.id }
    });

    res.json(complaints);
});

// Delete own reported complaint
router.delete("/complaints/:id", async function (req, res) {
    const deleted = await sequelize.transaction(async transaction => {
        const complaint = await Complaint.findOne({
            where: { id: req.params.id, user_id: req.user.id, status: "Reported" },
            transaction, lock: transaction.LOCK.UPDATE
        });
        if (!complaint) return null;
        await complaint.destroy({ transaction });
        return complaint;
    });

    if (!deleted) return res.status(404).json({ message: "Complaint cannot be deleted" });
    // Remove the cloud asset after the database commit. The photo endpoint no longer grants access.
    if (deleted.image_public_id) await images.remove(deleted.image_public_id).catch(() => console.error("Complaint photo cleanup failed"));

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