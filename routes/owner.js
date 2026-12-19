const express = require("express");
const auth = require("../middleware/auth");
const {
  PG,
  Room,
  User,
  Notification,
  Complaint,
  Feedback,
  Announcement,
} = require("../models");
const sequelize = require("../config/db");

const router = express.Router();
function validCharge(v) {
  return (
    ["string", "number"].includes(typeof v) &&
    /^\d+(\.\d{1,2})?$/.test(String(v)) &&
    Number(v) <= 99999999
  );
}

// Protect all owner endpoints
router.use(auth("owner"));

// Find PG belonging to current owner
async function findPG(id, ownerId) {
  return PG.findOne({
    where: { id: id, owner_id: ownerId },
  });
}

// Create PG
router.post("/pgs", async function (req, res) {
  const {
    name,
    address,
    food_type = "optional",
    food_charge = 2000,
  } = req.body;
  if (!["none", "mandatory", "optional"].includes(food_type))
    return res.status(400).json({ message: "Invalid food facility" });

  if (
    !validCharge(food_charge) ||
    typeof name !== "string" ||
    !name.trim() ||
    typeof address !== "string" ||
    !address.trim()
  ) {
    return res.status(400).json({
      message: "Name and address required",
    });
  }

  const pg = await PG.create({
    name: name,
    address: address,
    food_type: food_type,
    food_charge: food_type === "none" ? 0 : Number(food_charge),
    owner_id: req.user.id,
  });

  res.status(201).json(pg);
});

// View owned PGs
router.get("/pgs", async function (req, res) {
  const pgs = await PG.findAll({
    where: { owner_id: req.user.id },
  });

  res.json(pgs);
});

// Room availability across this owner's PGs only.
router.get("/availability", async (req, res) => {
  const pgs = await PG.findAll({
    where: { owner_id: req.user.id },
    order: [
      ["name", "ASC"],
      ["id", "ASC"],
    ],
  });
  res.json(await require("../services/availability")(pgs));
});

// Edit owned PG. Food plans cannot change while residents are active.
router.patch("/pgs/:id", async function (req, res) {
  const { name, address, food_type, food_charge } = req.body;
  if (
    typeof name !== "string" ||
    !name.trim() ||
    typeof address !== "string" ||
    !address.trim() ||
    !["none", "mandatory", "optional"].includes(food_type) ||
    (food_charge !== undefined && !validCharge(food_charge))
  ) {
    return res.status(400).json({ message: "Invalid PG details" });
  }
  const result = await sequelize.transaction(async (transaction) => {
    const pg = await PG.findOne({
      where: { id: req.params.id, owner_id: req.user.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pg) return { code: 404, message: "PG not found" };
    if (
      pg.food_type !== food_type &&
      (await User.count({
        where: { pg_id: pg.id, role: "resident", status: "approved" },
        transaction,
      }))
    ) {
      return {
        code: 409,
        message: "Food plan cannot change while residents are active",
      };
    }
    if (pg.food_type !== food_type)
      await User.update(
        { food_opted: food_type === "mandatory" },
        {
          where: { pg_id: pg.id, role: "resident", status: "pending" },
          transaction,
        },
      );
    await pg.update(
      {
        name: name.trim(),
        address: address.trim(),
        food_type,
        food_charge: food_type === "none" ? 0 : (food_charge ?? pg.food_charge),
      },
      { transaction },
    );
    return { code: 200, message: "PG updated" };
  });
  res.status(result.code).json({ message: result.message });
});

// Create room
router.post("/rooms", async function (req, res) {
  const { pg_id, room_number, capacity, rent } = req.body;

  const pg = await findPG(pg_id, req.user.id);

  if (!pg) {
    return res.status(404).json({
      message: "PG not found",
    });
  }

  if (
    !room_number ||
    ![1, 2, 3, 4].includes(Number(capacity)) ||
    rent == null ||
    !Number.isFinite(Number(rent)) ||
    Number(rent) < 0
  ) {
    return res.status(400).json({
      message: "Invalid room details",
    });
  }

  const existing = await Room.findOne({
    where: { pg_id: pg_id, room_number: room_number },
  });

  if (existing) {
    return res.status(409).json({
      message: "Room already exists",
    });
  }

  const room = await Room.create({
    pg_id: pg_id,
    room_number: room_number,
    capacity: capacity,
    rent: rent,
  });

  res.status(201).json(room);
});

// View rooms
router.get("/rooms/:pg_id", async function (req, res) {
  const pg = await findPG(req.params.pg_id, req.user.id);

  if (!pg) {
    return res.status(404).json({
      message: "PG not found",
    });
  }

  const rooms = await Room.findAll({
    where: { pg_id: pg.id },
  });

  res.json(rooms);
});

router.patch("/rooms/:id", async function (req, res) {
  const { room_number, capacity, rent } = req.body;
  if (
    typeof room_number !== "string" ||
    !room_number.trim() ||
    ![1, 2, 3, 4].includes(Number(capacity)) ||
    rent == null ||
    !Number.isFinite(Number(rent)) ||
    Number(rent) < 0
  ) {
    return res.status(400).json({ message: "Invalid room details" });
  }
  const result = await sequelize.transaction(async (transaction) => {
    const room = await Room.findByPk(req.params.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!room || !(await findPG(room.pg_id, req.user.id)))
      return { code: 404, message: "Room not found" };
    const occupied = await User.count({
      where: { room_id: room.id, role: "resident", status: "approved" },
      transaction,
    });
    if (Number(capacity) < occupied)
      return { code: 409, message: "Capacity is below current occupancy" };
    await room.update(
      {
        room_number: room_number.trim(),
        capacity: Number(capacity),
        rent: Number(rent),
      },
      { transaction },
    );
    return { code: 200, message: "Room updated" };
  });
  res.status(result.code).json({ message: result.message });
});

// View warden applications
router.get("/wardens/:pg_id", async function (req, res) {
  const pg = await findPG(req.params.pg_id, req.user.id);

  if (!pg) {
    return res.status(404).json({
      message: "PG not found",
    });
  }

  const wardens = await User.findAll({
    where: {
      pg_id: pg.id,
      role: "warden",
    },
    attributes: { exclude: ["password", "token_version"] },
  });

  res.json(wardens);
});

// Approve or deactivate warden
router.patch("/wardens/:id", async function (req, res) {
  const { status } = req.body;
  if (!["approved", "rejected", "inactive"].includes(status)) {
    return res.status(400).json({
      message: "Invalid status",
    });
  }
  const target = await User.findOne({
    where: { id: req.params.id, role: "warden" },
  });
  if (!target) return res.status(404).json({ message: "Warden not found" });
  const result = await sequelize.transaction(async (transaction) => {
    // A PG row is shared by all approvals in this PG, so lock it first.
    const pg = await PG.findOne({
      where: { id: target.pg_id, owner_id: req.user.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pg) return { code: 403, message: "Access denied" };
    const warden = await User.findOne({
      where: { id: target.id, pg_id: pg.id, role: "warden" },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!warden) return { code: 404, message: "Warden not found" };
    if (status === "approved") {
      const existing = await User.findOne({
        where: { pg_id: pg.id, role: "warden", status: "approved" },
        transaction,
      });
      if (existing && existing.id !== warden.id)
        return { code: 409, message: "PG already has a warden" };
    }
    await warden.update({ status }, { transaction });
    await Notification.create(
      { user_id: warden.id, message: "Your account status is " + status },
      { transaction },
    );
    return { code: 200, message: "Warden status updated" };
  });
  res.status(result.code).json({ message: result.message });
});

// Owner may close an awaiting complaint only when its reporter has checked out.
router.patch("/complaints/:id/close", async (req, res) => {
  const reason = req.body?.reason;
  if (typeof reason !== "string" || !reason.trim() || reason.length > 1000)
    return res.status(400).json({ message: "Provide a closure reason" });
  const complaint = await Complaint.findByPk(req.params.id);
  if (!complaint || !(await findPG(complaint.pg_id, req.user.id)))
    return res.status(404).json({ message: "Complaint not found" });
  const reporter = await User.findByPk(complaint.user_id);
  if (
    complaint.status !== "Awaiting Confirmation" ||
    reporter?.status !== "inactive"
  )
    return res
      .status(409)
      .json({
        message: "Only awaiting complaints from former residents can be closed",
      });
  await require("../services/complaints").transition(
    complaint,
    "Fixed",
    false,
    reason.trim(),
  );
  res.json({ message: "Complaint closed with recorded reason" });
});
// Monitor complaints and feedback
router.get("/monitor/:pg_id", async function (req, res) {
  res.set("Cache-Control", "private, no-store");

  const pg = await findPG(req.params.pg_id, req.user.id);

  if (!pg) {
    return res.status(404).json({
      message: "PG not found",
    });
  }

  const complaints = await Complaint.findAll({
    where: { pg_id: pg.id },
    include: [{ model: User, attributes: ["status"] }],
  });

  const feedbacks = await Feedback.findAll({
    where: { pg_id: pg.id },
  });

  const announcements = await Announcement.findAll({
    where: { pg_id: pg.id },
    order: [["createdAt", "DESC"]],
  });
  res.json({
    announcements,
    complaints: complaints,
    feedbacks: feedbacks,
  });
});

module.exports = router;
