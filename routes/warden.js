const express = require("express");
const auth = require("../middleware/auth");

const {
  User,
  PG,
  Room,
  Complaint,
  Menu,
  FoodSkipping,
  Feedback,
  Announcement,
  Notification,
  RentBill,
  Allocation,
} = require("../models");

const router = express.Router();
const foodAccess = require("../middleware/food");
const sequelize = require("../config/db");
const { adjustBills } = require("../services/final-rent");

router.use(auth("warden"));

// View residents
router.get("/residents", async function (req, res) {
  const residents = await User.findAll({
    where: {
      pg_id: req.user.pg_id,
      role: "resident",
    },
    attributes: { exclude: ["password", "token_version"] },
  });

  res.json(residents);
});

// Change food preference for an approved resident of this PG only.
router.patch("/residents/:id/food", async function (req, res) {
  const { food_opted } = req.body;
  if (typeof food_opted !== "boolean")
    return res
      .status(400)
      .json({ message: "Choose With Food or Without Food" });
  const pg = await PG.findByPk(req.user.pg_id);
  if (!pg || pg.food_type !== "optional")
    return res
      .status(409)
      .json({
        message: "Food preference can only change in an optional-food PG",
      });
  const resident = await User.findOne({
    where: {
      id: req.params.id,
      pg_id: req.user.pg_id,
      role: "resident",
      status: "approved",
    },
  });
  if (!resident) return res.status(404).json({ message: "Resident not found" });
  await sequelize.transaction(async (transaction) => {
    await PG.findByPk(pg.id, { transaction, lock: transaction.LOCK.UPDATE });
    await resident.reload({ transaction, lock: transaction.LOCK.UPDATE });
    if (resident.status !== "approved")
      throw Object.assign(new Error("Resident is no longer active"), {
        status: 409,
      });
    if (resident.food_opted === food_opted) return;
    await resident.update({ food_opted }, { transaction });
    // Remove current/future skipping choices when unsubscribing; preserve history.
    if (!food_opted)
      await FoodSkipping.destroy({
        where: {
          user_id: resident.id,
          pg_id: pg.id,
          date: {
            [require("sequelize").Op.gte]:
              require("../services/food").schedule().today,
          },
        },
        transaction,
      });
    await Notification.create(
      {
        user_id: resident.id,
        message:
          "Food preference changed to " +
          (food_opted
            ? "With Food (+ Rs. " + pg.food_charge + "/month)"
            : "Without Food"),
      },
      { transaction },
    );
  });
  res.json({ message: "Food preference updated" });
});

// Room availability for the assigned PG only.
router.get("/availability", async (req, res) => {
  const pg = await PG.findByPk(req.user.pg_id);
  if (!pg) return res.status(404).json({ message: "Assigned PG not found" });
  res.json(await require("../services/availability")([pg]));
});

// View rooms
router.get("/rooms", async function (req, res) {
  const rooms = await Room.findAll({
    where: { pg_id: req.user.pg_id },
  });

  res.json(rooms);
});

// Approve resident and allocate room
router.patch("/residents/:id", async function (req, res) {
  const { room_id, status, food_opted } = req.body;

  if (!["approved", "rejected"].includes(status)) {
    return res.status(400).json({
      message: "Invalid status",
    });
  }

  // Lock the room first. Other approvals for this room must wait until this
  // transaction has counted occupants and committed the assignment.
  const result = await sequelize.transaction(async function (transaction) {
    const pg = await PG.findByPk(req.user.pg_id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pg) return { code: 404, message: "PG not found" };
    let room;
    if (status === "approved") {
      room = await Room.findOne({
        where: { id: room_id, pg_id: req.user.pg_id },
        transaction: transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!room) return { code: 404, message: "Room not found" };
    }

    const resident = await User.findOne({
      where: {
        id: req.params.id,
        pg_id: req.user.pg_id,
        role: "resident",
        status: "pending",
      },
      transaction: transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!resident) return { code: 404, message: "Pending resident not found" };

    if (status === "approved") {
      const occupied = await User.count({
        where: { room_id: room.id, role: "resident", status: "approved" },
        transaction: transaction,
      });
      if (occupied >= room.capacity)
        return { code: 400, message: "Room is full" };
      if (food_opted !== undefined && typeof food_opted !== "boolean")
        return { code: 400, message: "Invalid food preference" };
      const joined_on = require("../services/food").schedule().today;
      await resident.update(
        {
          status: "approved",
          room_id: room.id,
          joined_on,
          food_opted:
            pg.food_type === "mandatory" ||
            (pg.food_type === "optional" &&
              (food_opted ?? resident.food_opted)),
        },
        { transaction },
      );
      await Allocation.create(
        {
          user_id: resident.id,
          room_id: room.id,
          pg_id: pg.id,
          check_in: joined_on,
        },
        { transaction },
      );
    } else {
      await resident.update(
        { status: "rejected" },
        { transaction: transaction },
      );
    }

    await Notification.create(
      {
        user_id: resident.id,
        message: "Your registration is " + status,
      },
      { transaction: transaction },
    );
    return { code: 200, message: "Resident status updated" };
  });

  res.status(result.code).json({ message: result.message });
});

// View complaints
router.get("/complaints", async function (req, res) {
  res.set("Cache-Control", "private, no-store");
  const complaints = await Complaint.findAll({
    where: { pg_id: req.user.pg_id },
  });

  res.json(complaints);
});

// Update complaint status
router.patch("/complaints/:id", async function (req, res) {
  const { status } = req.body;

  if (!["Reported", "In Progress", "Fixed"].includes(status)) {
    return res.status(400).json({
      message: "Invalid status",
    });
  }

  const complaint = await Complaint.findOne({
    where: {
      id: req.params.id,
      pg_id: req.user.pg_id,
    },
  });

  if (!complaint) {
    return res.status(404).json({
      message: "Complaint not found",
    });
  }

  const next = status === "Fixed" ? "Awaiting Confirmation" : status;
  if (
    !(
      (complaint.status === "Reported" && next === "In Progress") ||
      (complaint.status === "In Progress" && next === "Awaiting Confirmation")
    )
  ) {
    return res.status(409).json({ message: "Invalid status transition" });
  }
  await require("../services/complaints").transition(complaint, next);

  res.json({ message: "Complaint updated" });
});

// Create or update food menu
router.post("/menus", foodAccess, async function (req, res) {
  const { day, breakfast, lunch, dinner } = req.body;

  if (
    ![
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ].includes(day) ||
    !breakfast ||
    !lunch ||
    !dinner
  ) {
    return res.status(400).json({
      message: "Invalid menu details",
    });
  }

  const [menu] = await Menu.findOrCreate({
    where: {
      pg_id: req.user.pg_id,
      day: day,
    },
    defaults: {
      breakfast: breakfast,
      lunch: lunch,
      dinner: dinner,
    },
  });

  await menu.update({
    breakfast: breakfast,
    lunch: lunch,
    dinner: dinner,
  });

  const pg = await PG.findByPk(req.user.pg_id);
  const residents = await User.findAll({
    where: {
      pg_id: req.user.pg_id,
      role: "resident",
      status: "approved",
      ...(pg.food_type === "optional" ? { food_opted: true } : {}),
    },
  });
  await Notification.bulkCreate(
    residents.map((r) => ({
      user_id: r.id,
      message: "Food menu updated for " + day,
    })),
  );
  res.json({ message: "Menu saved" });
});

// View food menus
router.get("/menus", foodAccess, async function (req, res) {
  const menus = await Menu.findAll({
    where: { pg_id: req.user.pg_id },
  });

  res.json(menus);
});

// View food feedback
router.get("/feedbacks", foodAccess, async function (req, res) {
  const feedbacks = await Feedback.findAll({
    where: { pg_id: req.user.pg_id },
  });

  res.json(feedbacks);
});

// Wardens can read the same notice board as residents, scoped to their PG.
router.get("/announcements", async (req, res) => {
  res.json(
    await Announcement.findAll({
      where: { pg_id: req.user.pg_id },
      order: [
        ["createdAt", "DESC"],
        ["id", "DESC"],
      ],
    }),
  );
});
// Publish announcement
router.post("/announcements", async function (req, res) {
  const { message } = req.body;

  if (typeof message !== "string" || !message.trim() || message.length > 5000) {
    return res.status(400).json({
      message: "Announcement required",
    });
  }

  await sequelize.transaction(async (transaction) => {
    await Announcement.create(
      {
        pg_id: req.user.pg_id,
        message: message.trim(),
      },
      { transaction },
    );

    const residents = await User.findAll({
      where: {
        pg_id: req.user.pg_id,
        role: "resident",
        status: "approved",
      },
    });

    const notifications = residents.map(function (resident) {
      return {
        user_id: resident.id,
        message: message,
      };
    });

    await Notification.bulkCreate(notifications, { transaction });
  });

  res.status(201).json({
    message: "Announcement published",
  });
});

// Approve or reject vacating request
router.patch("/vacating/:id", async function (req, res) {
  const { status } = req.body;

  if (!["approved", "rejected"].includes(status))
    return res.status(400).json({ message: "Invalid status" });
  const result = await sequelize.transaction(async (transaction) => {
    await PG.findByPk(req.user.pg_id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const resident = await User.findOne({
      where: {
        id: req.params.id,
        pg_id: req.user.pg_id,
        role: "resident",
        status: "approved",
        vacating_status: "pending",
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!resident) return { code: 404, message: "Vacating request not found" };
    await resident.update({ vacating_status: status }, { transaction });
    if (status === "approved") await adjustBills(resident, transaction);
    await Notification.create(
      { user_id: resident.id, message: "Vacating request " + status },
      { transaction },
    );
    return { code: 200, message: "Vacating request updated" };
  });
  res.status(result.code).json({ message: result.message });
});

// Complete checkout after resident leaves
router.patch("/checkout/:id", async function (req, res) {
  const result = await sequelize.transaction(async (transaction) => {
    await PG.findByPk(req.user.pg_id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const resident = await User.findOne({
      where: {
        id: req.params.id,
        pg_id: req.user.pg_id,
        role: "resident",
        status: "approved",
        vacating_status: "approved",
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!resident)
      return { code: 404, message: "Approved vacating request not found" };
    const today = require("../services/food").schedule().today;
    if (!resident.vacating_date || resident.vacating_date > today)
      return {
        code: 409,
        message: "Checkout is available on or after the approved vacating date",
      };
    await adjustBills(resident, transaction);
    const bills = await RentBill.findAll({
      where: { user_id: resident.id, pg_id: resident.pg_id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!bills.some((b) => b.month === resident.vacating_date.slice(0, 7)))
      return {
        code: 409,
        message:
          "Ask the owner to generate the final month's bill before checkout",
      };
    if (bills.some((b) => !["paid", "verified"].includes(b.status)))
      return {
        code: 409,
        message: "Settle and verify all outstanding rent before checkout",
      };
    await Allocation.update(
      { check_out: resident.vacating_date },
      { where: { user_id: resident.id, check_out: null }, transaction },
    );
    await resident.update(
      { status: "inactive", room_id: null, vacating_status: "completed" },
      { transaction },
    );
    return { code: 200, message: "Checkout completed" };
  });
  res.status(result.code).json({ message: result.message });
});

module.exports = router;
