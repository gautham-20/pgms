const sequelize = require("../config/db");
const {
  Complaint,
  ComplaintLike,
  User,
  PG,
  Notification,
} = require("../models");

// Update status and create notifications together, or roll back both.
async function transition(
  complaint,
  status,
  reopened = false,
  closureReason = null,
) {
  await sequelize.transaction(async function (transaction) {
    const current = await Complaint.findByPk(complaint.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!current || current.status !== complaint.status) {
      const error = new Error(
        "Complaint status changed. Refresh and try again.",
      );
      error.status = 409;
      throw error;
    }
    await current.update(
      {
        status,
        ...(closureReason ? { closure_reason: closureReason } : {}),
        status_changed_at: new Date(),
        escalated: false,
      },
      { transaction },
    );
    const likes =
      current.visibility === "private"
        ? []
        : await ComplaintLike.findAll({
            where: { complaint_id: current.id },
            transaction,
          });
    const wardens = await User.findAll({
      where: { pg_id: current.pg_id, role: "warden", status: "approved" },
      transaction,
    });
    const pg = await PG.findByPk(current.pg_id, { transaction });
    const ids = new Set(
      [
        current.user_id,
        ...likes.map((l) => l.user_id),
        ...wardens.map((w) => w.id),
        pg?.owner_id,
      ].filter(Boolean),
    );
    const message =
      current.title +
      " - " +
      (reopened
        ? "Reopened by resident"
        : status === "Awaiting Confirmation"
          ? "Warden marked Fixed; reporter must verify"
          : status);
    await Notification.bulkCreate(
      [...ids].map((user_id) => ({ user_id, message })),
      { transaction },
    );
  });
}
module.exports = { transition };
