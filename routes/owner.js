const express = require("express");
const auth = require("../middleware/auth");
const { PG, Room, User, Notification, Complaint, Feedback } = require("../models");

const router = express.Router();

// Protect all owner endpoints
router.use(auth("owner"));

// Find PG belonging to current owner
async function findPG(id, ownerId) {
    return PG.findOne({
        where: { id: id, owner_id: ownerId }
    });
}

// Create PG
router.post("/pgs", async function (req, res) {
    const { name, address, food_type = "optional" } = req.body;
    if (!["none", "mandatory", "optional"].includes(food_type)) return res.status(400).json({ message: "Invalid food facility" });

    if (!name || !address) {
        return res.status(400).json({
            message: "Name and address required"
        });
    }

    const pg = await PG.create({
        name: name,
        address: address,
        food_type: food_type,
        owner_id: req.user.id
    });

    res.status(201).json(pg);
});

// View owned PGs
router.get("/pgs", async function (req, res) {
    const pgs = await PG.findAll({
        where: { owner_id: req.user.id }
    });

    res.json(pgs);
});

// Create room
router.post("/rooms", async function (req, res) {
    const { pg_id, room_number, capacity, rent } = req.body;

    const pg = await findPG(pg_id, req.user.id);

    if (!pg) {
        return res.status(404).json({
            message: "PG not found"
        });
    }

    if (!room_number || ![1, 2, 3, 4].includes(Number(capacity))
        || rent == null || !Number.isFinite(Number(rent))
        || Number(rent) < 0) {
        return res.status(400).json({
            message: "Invalid room details"
        });
    }

    const existing = await Room.findOne({
        where: { pg_id: pg_id, room_number: room_number }
    });

    if (existing) {
        return res.status(409).json({
            message: "Room already exists"
        });
    }

    const room = await Room.create({
        pg_id: pg_id,
        room_number: room_number,
        capacity: capacity,
        rent: rent
    });

    res.status(201).json(room);
});

// View rooms
router.get("/rooms/:pg_id", async function (req, res) {
    const pg = await findPG(req.params.pg_id, req.user.id);

    if (!pg) {
        return res.status(404).json({
            message: "PG not found"
        });
    }

    const rooms = await Room.findAll({
        where: { pg_id: pg.id }
    });

    res.json(rooms);
});

// View warden applications
router.get("/wardens/:pg_id", async function (req, res) {
    const pg = await findPG(req.params.pg_id, req.user.id);

    if (!pg) {
        return res.status(404).json({
            message: "PG not found"
        });
    }

    const wardens = await User.findAll({
        where: {
            pg_id: pg.id,
            role: "warden"
        },
        attributes: { exclude: ["password"] }
    });

    res.json(wardens);
});

// Approve or deactivate warden
router.patch("/wardens/:id", async function (req, res) {
    const { status } = req.body;

    const warden = await User.findOne({
        where: {
            id: req.params.id,
            role: "warden"
        }
    });

    if (!warden) {
        return res.status(404).json({
            message: "Warden not found"
        });
    }

    const pg = await findPG(warden.pg_id, req.user.id);

    if (!pg) {
        return res.status(403).json({
            message: "Access denied"
        });
    }

    if (!["approved", "rejected", "inactive"].includes(status)) {
        return res.status(400).json({
            message: "Invalid status"
        });
    }

    if (status === "approved") {
        const existing = await User.findOne({
            where: {
                pg_id: pg.id,
                role: "warden",
                status: "approved"
            }
        });

        if (existing && existing.id !== warden.id) {
            return res.status(409).json({
                message: "PG already has a warden"
            });
        }
    }

    await warden.update({ status: status });

    await Notification.create({
        user_id: warden.id,
        message: "Your account status is " + status
    });

    res.json({
        message: "Warden status updated"
    });
});

// Monitor complaints and feedback
router.get("/monitor/:pg_id", async function (req, res) {

    const pg = await findPG(
        req.params.pg_id,
        req.user.id
    );

    if (!pg) {
        return res.status(404).json({
            message: "PG not found"
        });
    }

    const complaints = await Complaint.findAll({
        where: { pg_id: pg.id }
    });

    const feedbacks = await Feedback.findAll({
        where: { pg_id: pg.id }
    });

    res.json({
        complaints: complaints,
        feedbacks: feedbacks
    });
});

module.exports = router;