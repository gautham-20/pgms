const express = require("express");
const auth = require("../middleware/auth");
const { Notification } = require("../models");

const router = express.Router();

// Allow all approved users
router.use(auth());

// Get unread notifications
router.get("/", async function (req, res) {
    const notifications = await Notification.findAll({
        where: {
            user_id: req.user.id,
            is_read: false
        },
        order: [["createdAt", "DESC"]]
    });

    res.json(notifications);
});

// Mark notification as read
router.patch("/:id", async function (req, res) {
    const [updated] = await Notification.update(
        { is_read: true },
        {
            where: {
                id: req.params.id,
                user_id: req.user.id
            }
        }
    );

    if (!updated) {
        return res.status(404).json({
            message: "Notification not found"
        });
    }

    res.json({
        message: "Notification marked as read"
    });
});

module.exports = router;