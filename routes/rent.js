const router = require("express").Router();
const auth = require("../middleware/auth");
const sequelize = require("../config/db");
const {
  PG,
  User,
  Room,
  RentBill,
  RentCollection,
  Notification,
} = require("../models");
const { schedule } = require("../services/food");
const {
  prorate,
  dueDate,
  roundMoney,
  refundDue,
} = require("../services/billing");
const { adjustBills } = require("../services/final-rent");

const billIncludes = [
  { model: User, attributes: ["id", "name"] },
  {
    model: RentCollection,
    as: "collections",
    include: [
      { model: User, as: "collector", attributes: ["id", "name"] },
      { model: User, as: "verifier", attributes: ["id", "name"] },
    ],
  },
];

async function listBills(where) {
  const rows = await RentBill.findAll({
    where,
    include: billIncludes,
    order: [
      ["month", "DESC"],
      ["id", "DESC"],
    ],
  });
  return rows.map((row) => {
    const bill = row.toJSON();
    return { ...bill, refund_due: refundDue(bill, bill.collections) };
  });
}

router.get("/mine", auth("resident", true), async (req, res) => {
  res.json(await listBills({ user_id: req.user.id, pg_id: req.user.pg_id }));
});

router.get("/assigned", auth("warden"), async (req, res) => {
  if (!req.user.pg_id)
    return res.status(404).json({ message: "Assigned PG not found" });
  res.json(await listBills({ pg_id: req.user.pg_id }));
});

router.get("/pgs/:id", auth("owner"), async (req, res) => {
  const pg = await PG.findOne({
    where: { id: req.params.id, owner_id: req.user.id },
  });
  if (!pg) return res.status(404).json({ message: "PG not found" });
  res.json(await listBills({ pg_id: pg.id }));
});

router.post("/pgs/:id/generate", auth("owner"), async (req, res) => {
  const currentMonth = schedule().today.slice(0, 7);
  const result = await sequelize.transaction(async (transaction) => {
    const pg = await PG.findOne({
      where: { id: req.params.id, owner_id: req.user.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pg) return { code: 404, message: "PG not found" };
    const residents = await User.findAll({
      where: { pg_id: pg.id, role: "resident", status: "approved" },
      include: [Room],
      transaction,
    });
    let created = 0,
      existing = 0,
      skipped = 0,
      adjusted = 0;
    for (const resident of residents) {
      const departure =
        resident.vacating_status === "approved" ? resident.vacating_date : null;
      // If administrative checkout is delayed into a later month, issue
      // the missing final-month bill rather than charging after departure.
      const month =
        departure && departure.slice(0, 7) < currentMonth
          ? departure.slice(0, 7)
          : currentMonth;
      adjusted += await adjustBills(resident, transaction);
      if (
        !resident.room ||
        resident.room.pg_id !== pg.id ||
        resident.room.rent == null
      ) {
        skipped++;
        continue;
      }
      const food_charge =
        pg.food_type === "mandatory" ||
        (pg.food_type === "optional" && resident.food_opted)
          ? Number(pg.food_charge)
          : 0;
      const monthly_room_rate = Number(resident.room.rent);
      const billing_end =
        departure && departure.slice(0, 7) === month ? departure : null;
      const room_rent = prorate(
        monthly_room_rate,
        month,
        resident.joined_on,
        billing_end,
      );
      const chargedFood = prorate(
        food_charge,
        month,
        resident.joined_on,
        billing_end,
      );
      const total = roundMoney(room_rent + chargedFood);
      const [bill, isNew] = await RentBill.findOrCreate({
        where: { user_id: resident.id, month },
        defaults: {
          pg_id: pg.id,
          room_rent,
          food_charge: chargedFood,
          total,
          monthly_room_rate,
          monthly_food_rate: food_charge,
          billing_end,
          due_date: dueDate(month),
          ...(total === 0 ? { status: "verified", paid_at: new Date() } : {}),
        },
        transaction,
      });
      if (isNew) {
        created++;
        await Notification.create(
          {
            user_id: resident.id,
            message: "Rent bill for " + month + ": Rs. " + bill.total,
          },
          { transaction },
        );
      } else existing++;
    }
    let message = created
      ? created + " rent bill(s) created"
      : existing && !skipped
        ? "All eligible residents already have rent bills"
        : "No new rent bills created";
    if (existing && (created || skipped))
      message += ". " + existing + " already existed";
    if (adjusted) message += ". " + adjusted + " final bill(s) adjusted";
    if (skipped)
      message +=
        ". " + skipped + " resident(s) skipped due to missing room or rent";
    if (!residents.length) message += ". No approved residents";
    return { code: 200, message };
  });
  res.status(result.code).json({ message: result.message });
});

// A warden records a full payment only for their assigned PG; an owner can
// record a payment for a PG they own. Recording never verifies the money.
router.post("/bills/:id/collect", auth(), async (req, res) => {
  if (!["owner", "warden"].includes(req.user.role))
    return res.status(403).json({ message: "Access denied" });
  const { amount, method, reference } = req.body || {};
  if (
    !["string", "number"].includes(typeof amount) ||
    !/^\d+(\.\d{1,2})?$/.test(String(amount)) ||
    !Number.isFinite(Number(amount)) ||
    Number(amount) <= 0 ||
    !["cash", "upi", "bank_transfer"].includes(method) ||
    typeof reference !== "string" ||
    !reference.trim() ||
    reference.length > 150
  ) {
    return res
      .status(400)
      .json({ message: "Enter a valid full payment and reference" });
  }
  const result = await sequelize.transaction(async (transaction) => {
    const bill = await RentBill.findByPk(req.params.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!bill) return { code: 404, message: "Bill not found" };
    const pg = await PG.findOne({ where: { id: bill.pg_id }, transaction });
    if (!pg) return { code: 403, message: "Access denied" };
    if (
      req.user.role === "owner"
        ? pg.owner_id !== req.user.id
        : bill.pg_id !== req.user.pg_id
    ) {
      return { code: 403, message: "Access denied" };
    }
    if (!["pending", "disputed"].includes(bill.status))
      return { code: 409, message: "This bill is already collected or closed" };
    if (
      Math.round(Number(amount) * 100) !== Math.round(Number(bill.total) * 100)
    ) {
      return { code: 400, message: "Enter the full bill amount" };
    }
    const direct = req.user.role === "owner";
    const now = new Date();
    await RentCollection.create(
      {
        ...(direct
          ? { status: "verified", verified_by: req.user.id, verified_at: now }
          : {}),
        bill_id: bill.id,
        amount: bill.total,
        method,
        reference: typeof reference === "string" ? reference.trim() : null,
        collected_by: req.user.id,
      },
      { transaction },
    );
    await bill.update(
      direct ? { status: "verified", paid_at: now } : { status: "collected" },
      { transaction },
    );
    await Notification.create(
      {
        user_id: bill.user_id,
        message:
          "Rent for " +
          bill.month +
          (direct
            ? " paid directly to owner"
            : " collected; awaiting owner verification"),
      },
      { transaction },
    );
    if (pg.owner_id !== req.user.id)
      await Notification.create(
        {
          user_id: pg.owner_id,
          message: "Rent collected for " + bill.month + "; please verify",
        },
        { transaction },
      );
    return {
      code: 200,
      message: direct
        ? "Direct owner payment recorded"
        : "Payment recorded; awaiting owner verification",
    };
  });
  res.status(result.code).json({ message: result.message });
});

router.patch("/collections/:id", auth("owner"), async (req, res) => {
  const { status, reason } = req.body || {};
  if (
    !["verified", "rejected"].includes(status) ||
    (status === "rejected" && (typeof reason !== "string" || !reason.trim()))
  ) {
    return res
      .status(400)
      .json({ message: "Choose Verify or give a rejection reason" });
  }
  const target = await RentCollection.findByPk(req.params.id);
  if (!target) return res.status(404).json({ message: "Collection not found" });
  const result = await sequelize.transaction(async (transaction) => {
    // All collection changes lock their bill first, preventing two decisions.
    const bill = await RentBill.findByPk(target.bill_id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!bill) return { code: 404, message: "Bill not found" };
    const pg = await PG.findOne({
      where: { id: bill.pg_id, owner_id: req.user.id },
      transaction,
    });
    if (!pg) return { code: 403, message: "Access denied" };
    const collection = await RentCollection.findOne({
      where: { id: target.id, bill_id: bill.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (
      !collection ||
      collection.status !== "collected" ||
      bill.status !== "collected"
    ) {
      return { code: 409, message: "Collection already reviewed" };
    }
    if (status === "verified") {
      const now = new Date();
      await collection.update(
        { status, verified_by: req.user.id, verified_at: now },
        { transaction },
      );
      await bill.update({ status: "verified", paid_at: now }, { transaction });
    } else {
      await collection.update(
        {
          status,
          verified_by: req.user.id,
          rejected_at: new Date(),
          rejection_reason: reason.trim(),
        },
        { transaction },
      );
      await bill.update(
        Number(bill.total) === 0
          ? { status: "verified", paid_at: new Date() }
          : { status: "disputed", paid_at: null },
        { transaction },
      );
    }
    await Notification.create(
      {
        user_id: bill.user_id,
        message:
          "Rent for " +
          bill.month +
          " " +
          status +
          (status === "rejected" ? ": " + reason.trim() : ""),
      },
      { transaction },
    );
    if (collection.collected_by !== req.user.id)
      await Notification.create(
        {
          user_id: collection.collected_by,
          message: "Rent collection for " + bill.month + " " + status,
        },
        { transaction },
      );
    return { code: 200, message: "Collection " + status };
  });
  res.status(result.code).json({ message: result.message });
});

// Record an actual refund manually, retaining all original payment receipts.
router.post("/bills/:id/refund", auth("owner"), async (req, res) => {
  const reference = req.body?.reference;
  if (
    typeof reference !== "string" ||
    !reference.trim() ||
    reference.length > 150
  )
    return res
      .status(400)
      .json({ message: "Enter the actual refund receipt reference" });
  const result = await sequelize.transaction(async (transaction) => {
    const bill = await RentBill.findByPk(req.params.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!bill) return { code: 404, message: "Bill not found" };
    const pg = await PG.findOne({
      where: { id: bill.pg_id, owner_id: req.user.id },
      transaction,
    });
    if (!pg) return { code: 403, message: "Access denied" };
    const collections = await RentCollection.findAll({
      where: { bill_id: bill.id },
      transaction,
    });
    const amount = refundDue(bill, collections);
    if (!amount)
      return { code: 409, message: "No verified overpayment to refund" };
    await bill.update(
      {
        refund_amount: roundMoney(Number(bill.refund_amount || 0) + amount),
        refund_reference: reference.trim(),
        refunded_at: new Date(),
        refunded_by: req.user.id,
      },
      { transaction },
    );
    await Notification.create(
      {
        user_id: bill.user_id,
        message: "Refund recorded for " + bill.month + ": Rs. " + amount,
      },
      { transaction },
    );
    return { code: 200, message: "Refund recorded" };
  });
  res.status(result.code).json({ message: result.message });
});

module.exports = router;
