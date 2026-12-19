// Read-only report calculations. No database tables or records are changed.
function roomAvailability(pgs, rooms, residents) {
  const counts = new Map();
  for (const resident of residents) {
    const key = resident.pg_id + ":" + resident.room_id;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return pgs.map((pg) => ({
    id: pg.id,
    name: pg.name,
    rooms: rooms
      .filter((room) => room.pg_id === pg.id)
      .map((room) => {
        const occupied = counts.get(pg.id + ":" + room.id) || 0;
        const capacity = Number(room.capacity);
        return {
          room_number: room.room_number,
          capacity,
          occupied,
          available: Math.max(0, capacity - occupied),
          rent: room.rent,
          status:
            occupied > capacity
              ? "Over capacity"
              : occupied === capacity
                ? "Full"
                : "Available",
        };
      }),
  }));
}

function mealSummary(residents, records, dates, rooms) {
  const roomNumbers = new Map(rooms.map((room) => [room.id, room.room_number]));
  return dates.map((date) => {
    const byUser = new Map(
      records
        .filter((record) => record.date === date)
        .map((record) => [record.user_id, record]),
    );
    const details = residents.map((resident) => {
      const record = byUser.get(resident.id);
      const row = {
        name: resident.name,
        room_number: roomNumbers.get(resident.room_id) || "-",
        submitted: !!record,
      };
      for (const meal of ["breakfast", "lunch", "dinner"]) {
        row[meal] = !record
          ? "Not submitted"
          : record[meal]
            ? "Skipping"
            : "Eating";
      }
      return row;
    });
    const summary = {
      date,
      residents: details.length,
      submitted: details.filter((row) => row.submitted).length,
      details,
    };
    for (const meal of ["breakfast", "lunch", "dinner"]) {
      summary[meal] =
        details.length -
        details.filter((row) => row[meal] === "Skipping").length;
    }
    return summary;
  });
}
module.exports = { roomAvailability, mealSummary };
