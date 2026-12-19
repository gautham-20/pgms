const sequelize = require("../config/db");
const { User, PG, RentBill, Notification } = require("../models");
const { Op } = require("sequelize");
const { finalCharges } = require("./billing");

// Call while the PG and resident are protected by the transaction.
async function adjustBills(resident, transaction) {
  if (resident.vacating_status !== "approved" || !resident.vacating_date)
    return 0;
  const date = resident.vacating_date;
  const bills = await RentBill.findAll({
    where: {
      user_id: resident.id,
      pg_id: resident.pg_id,
      month: { [Op.gte]: date.slice(0, 7) },
    },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  let adjusted = 0;
  for (const bill of bills) {
    if (bill.billing_end === date) continue;
    const values = finalCharges(bill, resident.joined_on, date);
    if (["pending", "disputed"].includes(bill.status) && values.total === 0) {
      values.status = "verified";
      values.paid_at = new Date();
    }
    await bill.update(values, { transaction });
    adjusted++;
    await Notification.create(
      {
        user_id: resident.id,
        message:
          "Final rent for " +
          bill.month +
          " adjusted through " +
          date +
          ": Rs. " +
          values.total,
      },
      { transaction },
    );
  }
  return adjusted;
}

// Upgrade existing approved vacating requests, including bills already issued.
async function reconcileApprovedVacating() {
  const residents = await User.findAll({
    where: {
      role: "resident",
      status: "approved",
      vacating_status: "approved",
    },
  });
  for (const item of residents) {
    await sequelize.transaction(async (transaction) => {
      await PG.findByPk(item.pg_id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const resident = await User.findByPk(item.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (
        resident &&
        resident.status === "approved" &&
        resident.pg_id === item.pg_id
      )
        await adjustBills(resident, transaction);
    });
  }
}
module.exports = { adjustBills, reconcileApprovedVacating };
