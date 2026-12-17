const express = require("express");
const auth = require("../middleware/auth");
const { Complaint, ComplaintLike, User, PG, Notification } = require("../models");

const router = express.Router();

// All logged-in users can view the common complaint board
router.use(auth());

// List complaints visible to the current user:
// owner sees everything, others see complaints from their own PG
router.get("/complaints", async function (req, res) {
    const where = req.user.role === "owner" ? { pg_id: (await PG.findAll({ where: { owner_id: req.user.id }, attributes: ["id"] })).map(pg => pg.id) } : { pg_id: req.user.pg_id };

    const complaints = await Complaint.findAll({
        where: where,
        include: [ 
            { model: User, attributes: ["id", "name", "role"] },
            { model: ComplaintLike, as: "likes", attributes: ["user_id"], include: [{ model: User, attributes: ["id", "name", "role"] }] },
            { model: PG, attributes: ["name"] }
        ],
        order: [["createdAt", "DESC"]]
    });

    // Add like count and whether the current user already liked it
    const result = complaints.map(function (complaint) {
        const item = complaint.toJSON();
        item.likes = item.likes.filter(like => like.user && like.user.role === "resident" && like.user_id !== item.user_id);
        const likeUserIds = item.likes.map(function (like) {
            return like.user_id;
        });

        return {
            id: item.id,
            author_id: item.user_id,
            pg: item.pg ? item.pg.name : "Unknown",
            escalated: item.escalated,
            affected: item.likes.map(like => like.user.name),
            title: item.title,
            description: item.description,
            status: item.status,
            createdAt: item.createdAt,
            author: item.user ? item.user.name : "Unknown",
            author_role: item.user ? item.user.role : "",
            like_count: likeUserIds.length,
            liked: likeUserIds.includes(req.user.id)
        };
    });

    res.json(result);
});

// Toggle like on a complaint ("I am also facing this issue")
router.post("/complaints/:id/like", async function (req, res) {
    if (req.user.role !== "resident") return res.status(403).json({ message: "Residents only" });
    const complaint = await Complaint.findByPk(req.params.id);

    if (!complaint) {
        return res.status(404).json({ message: "Complaint not found" });
    }

    // Residents/wardens can only like complaints from their own PG
    if (req.user.role !== "owner" && complaint.pg_id !== req.user.pg_id) {
        return res.status(403).json({ message: "Access denied" });
    }

    if (complaint.status === "Fixed" || complaint.user_id === req.user.id) return res.status(400).json({ message: "Cannot join this complaint" });
    const existing = await ComplaintLike.findOne({
        where: {
            complaint_id: complaint.id,
            user_id: req.user.id
        }
    });

    let liked;

    if (existing) {
        await existing.destroy();
        liked = false;
    } else {
        await ComplaintLike.create({
            complaint_id: complaint.id,
            user_id: req.user.id
        });
        liked = true;
        const warden = await User.findOne({ where: { pg_id: complaint.pg_id, role: "warden", status: "approved" } });
        const pg = await PG.findByPk(complaint.pg_id);
        const ids = [warden?.id, pg?.owner_id].filter(Boolean);
        await Notification.bulkCreate(ids.map(id => ({ user_id: id, message: req.user.name + " also faces: " + complaint.title })));

    }

    const like_count = await ComplaintLike.count({
        where: { complaint_id: complaint.id }
    });

    res.json({ liked: liked, like_count: like_count });
});

module.exports = router;
