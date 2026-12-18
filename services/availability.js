const { Room, User } = require("../models");
const { roomAvailability } = require("./reporting");

// Called only with PGs authorized by the owner/warden route.
async function listAvailability(pgs) {
    const ids = pgs.map(pg => pg.id);
    if (!ids.length) return [];
    const rooms = await Room.findAll({
        where: { pg_id: ids }, order: [["room_number", "ASC"]]
    });
    const residents = await User.findAll({
        where: { pg_id: ids, role: "resident", status: "approved" },
        attributes: ["pg_id", "room_id"]
    });
    return roomAvailability(pgs, rooms, residents);
}
module.exports = listAvailability;
