const sequelize = require("../config/db");
const { Complaint, PG, User, Notification, FoodSkipping } = require("../models");
const { Op } = require("sequelize");
const { schedule } = require("./food");
let running = false;
async function jobs() {
    if (running) return;
    running = true;
    try {
        const complaints = await Complaint.findAll({ where: { escalated: false, status: { [Op.ne]: "Fixed" } } });
        for (const complaint of complaints) {
            try { await sequelize.transaction(async transaction => {
                const c = await Complaint.findByPk(complaint.id, { transaction, lock: transaction.LOCK.UPDATE });
                if (!c || c.escalated || c.status === "Fixed") return;
                const hours = c.status === "In Progress" ? 48 : 24;
                if (Date.now() - new Date(c.status_changed_at || c.updatedAt).getTime() < hours * 3600000) return;
                const pg = await PG.findByPk(c.pg_id, { transaction });
                if (!pg) return;
                await Notification.create({ user_id: pg.owner_id, message: "Escalated: " + c.title + " (" + pg.name + ") unchanged for " + hours + " hours" }, { transaction });
                await c.update({ escalated: true }, { transaction });
            }); } catch (error) { console.error("Escalation " + complaint.id + ":", error.message); }
        }
        const { tomorrow, hour } = schedule();
        if (hour >= 18) {
            const users = await User.findAll({ where: { status: "approved", role: ["warden", "resident"] } });
            for (const user of users) {
                try {
                const pg = await PG.findByPk(user.pg_id);
                if (!pg || pg.food_type === "none" || (user.role === "resident" && pg.food_type === "optional" && !user.food_opted)) continue;
                const reminders = [];
                if (hour < 21 && (user.role === "warden" || !await FoodSkipping.findOne({ where: { user_id: user.id, date: tomorrow } }))) reminders.push(["collect", user.role === "warden" ? "Gentle reminder: collect tomorrow's meal skipping forms" : "Please submit tomorrow's meal skipping form before 9 PM"]);
                if (hour >= 21 && user.role === "warden") reminders.push(["summary", "Tomorrow's meal summary is ready"]);
                for (const [kind, message] of reminders) {
                    const event_key = kind + ":" + tomorrow + ":" + user.id;
                    await Notification.findOrCreate({ where: { event_key }, defaults: { user_id: user.id, message } });
                }
                } catch (error) { console.error("Meal reminder " + user.id + ":", error.message); }
            }
        }
    } catch (error) { console.error("Scheduled job:", error.message); }
    finally { running = false; }
}
function startJobs() { jobs(); setInterval(jobs, 60000); }
module.exports = { startJobs, jobs };
