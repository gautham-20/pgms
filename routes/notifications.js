const express = require("express");
const auth = require("../middleware/auth");
const { Notification, PushSubscription } = require("../models");
const push = require("../services/push");

const router = express.Router();

// Allow all approved users
router.use(auth());

router.get("/push-key", function (req, res) {
    res.json({ publicKey: push.enabled() ? process.env.VAPID_PUBLIC_KEY : null });
});

router.post("/subscribe", async function (req, res) {
    if (!push.enabled()) return res.status(503).json({ message: "Browser push is not configured" });
    const { endpoint, keys } = req.body || {};
    if (typeof endpoint !== "string" || !push.safeEndpoint(endpoint) || endpoint.length > 2048
        || typeof keys?.p256dh !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(keys.p256dh) || typeof keys?.auth !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(keys.auth)) {
        return res.status(400).json({ message: "Invalid browser subscription" });
    }
    const [subscription] = await PushSubscription.findOrCreate({
        where: { endpoint },
        defaults: { endpoint, p256dh: keys.p256dh, auth: keys.auth, user_id: req.user.id }
    });
    await subscription.update({ user_id: req.user.id, p256dh: keys.p256dh, auth: keys.auth });
    res.json({ message: "Browser notifications enabled" });
});

router.delete("/subscribe", async function (req, res) {
    await PushSubscription.destroy({ where: { endpoint: req.body?.endpoint || "", user_id: req.user.id } });
    res.json({ message: "Browser subscription removed" });
});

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
