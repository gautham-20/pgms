const router = require("express").Router();
const auth = require("../middleware/auth");
const { FoodSkipping, User, PG, Notification, Room } = require("../models");
const { schedule } = require("../services/food");

router.get(
  "/mine",
  auth("resident"),
  require("../middleware/food"),
  async (req, res) => {
    const { tomorrow, hour } = schedule();
    const record = await FoodSkipping.findOne({
      where: { user_id: req.user.id, date: tomorrow, pg_id: req.user.pg_id },
    });
    res.json({ date: tomorrow, closed: hour >= 21, record });
  },
);
router.post(
  "/mine",
  auth("resident"),
  require("../middleware/food"),
  async (req, res) => {
    const { tomorrow, hour } = schedule();
    if (hour >= 21)
      return res
        .status(409)
        .json({ message: "Tomorrow's form closed at 9 PM" });
    const { breakfast, lunch, dinner } = req.body;
    if (![breakfast, lunch, dinner].every((v) => typeof v === "boolean"))
      return res.status(400).json({ message: "Invalid meal selections" });
    await require("../config/db").transaction(async (transaction) => {
      const user = await User.findByPk(req.user.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const pg = await PG.findByPk(user.pg_id, { transaction });
      if (
        user.status !== "approved" ||
        pg.food_type === "none" ||
        (pg.food_type === "optional" && !user.food_opted)
      )
        throw Object.assign(new Error("Food access changed"), { status: 409 });
      const where = { user_id: user.id, pg_id: user.pg_id, date: tomorrow };
      const existing = await FoodSkipping.findOne({ where, transaction });
      if (
        existing &&
        ["breakfast", "lunch", "dinner"].every(
          (key) => existing[key] === req.body[key],
        )
      )
        return;
      await FoodSkipping.upsert(
        { ...where, breakfast, lunch, dinner },
        { transaction },
      );
      const warden = await User.findOne({
        where: { pg_id: user.pg_id, role: "warden", status: "approved" },
        transaction,
      });
      if (warden)
        await Notification.create(
          {
            user_id: warden.id,
            message: user.name + " updated meal preferences for " + tomorrow,
          },
          { transaction },
        );
    });
    res.json({ message: "Food skipping saved" });
  },
);
router.get(
  "/summary",
  auth("warden"),
  require("../middleware/food"),
  async (req, res) => {
    const { today, tomorrow, hour } = schedule();
    const pg = await PG.findByPk(req.user.pg_id);
    const residents = await User.findAll({
      where: {
        pg_id: req.user.pg_id,
        role: "resident",
        status: "approved",
        ...(pg.food_type === "optional" ? { food_opted: true } : {}),
      },
      attributes: ["id", "name", "room_id"],
      order: [
        ["name", "ASC"],
        ["id", "ASC"],
      ],
    });
    const records = await FoodSkipping.findAll({
      where: {
        pg_id: req.user.pg_id,
        date: [today, tomorrow],
        user_id: residents.map((r) => r.id),
      },
    });
    const rooms = await Room.findAll({
      where: { pg_id: pg.id },
      attributes: ["id", "room_number"],
    });
    const result = require("../services/reporting").mealSummary(
      residents,
      records,
      [today, tomorrow],
      rooms,
    );
    result[0].closed = true;
    result[1].closed = hour >= 21;
    res.json(result);
  },
);
module.exports = router;
