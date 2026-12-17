// All deadlines use Indian Standard Time, independent of server timezone.
function schedule(now = new Date()) {
    const local = new Date(now.getTime() + 330 * 60000);
    const hour = local.getUTCHours();
    const today = local.toISOString().slice(0, 10);
    local.setUTCDate(local.getUTCDate() + 1);
    return { today, tomorrow: local.toISOString().slice(0, 10), hour };
}
module.exports = { schedule };
