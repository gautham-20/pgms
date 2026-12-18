const express = require("express");
const auth = require("../middleware/auth");
const { Complaint, ComplaintLike, User, PG, Notification } = require("../models");
const sequelize = require("../config/db");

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
    const result = await sequelize.transaction(async transaction => {
        // Serialize toggles on this complaint, including two clicks by one user.
        const complaint = await Complaint.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!complaint) return { code: 404, message: "Complaint not found" };
        if (complaint.pg_id !== req.user.pg_id) return { code: 403, message: "Access denied" };
        if (complaint.status === "Fixed" || complaint.user_id === req.user.id) return { code: 400, message: "Cannot join this complaint" };
        const where = { complaint_id: complaint.id, user_id: req.user.id };
        const existing = await ComplaintLike.findOne({ where, transaction });
        let liked;
        if (existing) {
            await existing.destroy({ transaction });
            liked = false;
        } else {
            await ComplaintLike.create(where, { transaction });
            liked = true;
            const warden = await User.findOne({ where: { pg_id: complaint.pg_id, role: "warden", status: "approved" }, transaction });
            const pg = await PG.findByPk(complaint.pg_id, { transaction });
            const ids = [warden?.id, pg?.owner_id].filter(Boolean);
            await Notification.bulkCreate(ids.map(id => ({ user_id: id, message: req.user.name + " also faces: " + complaint.title })), { transaction });
        }
        const like_count = await ComplaintLike.count({ where: { complaint_id: complaint.id }, transaction });
        return { code: 200, liked, like_count };
    });
    if (result.code !== 200) return res.status(result.code).json({ message: result.message });
    res.json({ liked: result.liked, like_count: result.like_count });
});

module.exports = router;
