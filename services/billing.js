function dueDate(month) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}

function billableDays(month, joinedOn, vacatingOn) {
  const start = month + "-01";
  const end = dueDate(month);
  const first = joinedOn && joinedOn > start ? joinedOn : start;
  const last = vacatingOn && vacatingOn < end ? vacatingOn : end;
  return Math.max(0, (Date.parse(last) - Date.parse(first)) / 86400000 + 1);
}

function roundMoney(amount) {
  return Math.round((Number(amount) + Number.EPSILON) * 100) / 100;
}

function prorate(amount, month, joinedOn, vacatingOn) {
  return roundMoney(
    (amount * billableDays(month, joinedOn, vacatingOn)) /
      Number(dueDate(month).slice(-2)),
  );
}

// Existing bills retain their issued rates. Legacy bills have no monthly-rate
// snapshot, so scale the original rounded charges rather than today's prices.
function finalCharges(bill, joinedOn, vacatingOn) {
  const originalDays = billableDays(bill.month, joinedOn);
  const days = billableDays(bill.month, joinedOn, vacatingOn);
  const scaled = (monthly, original) =>
    monthly != null
      ? prorate(Number(monthly), bill.month, joinedOn, vacatingOn)
      : originalDays
        ? roundMoney((Number(original) * days) / originalDays)
        : 0;
  const originalRoom = bill.original_room_rent ?? bill.room_rent;
  const originalFood = bill.original_food_charge ?? bill.food_charge;
  const room_rent = scaled(bill.monthly_room_rate, originalRoom);
  const food_charge = scaled(bill.monthly_food_rate, originalFood);
  return {
    room_rent,
    food_charge,
    total: roundMoney(room_rent + food_charge),
    original_room_rent: originalRoom,
    original_food_charge: originalFood,
    billing_end: vacatingOn,
  };
}

function refundDue(bill, collections = []) {
  if (!["paid", "verified"].includes(bill.status)) return 0;
  const verified = collections.filter((c) => c.status === "verified");
  // Legacy paid bills may predate the collection-history table.
  const received = verified.length
    ? verified.reduce((sum, c) => sum + Number(c.amount), 0)
    : bill.status === "paid"
      ? Number(bill.original_room_rent ?? bill.room_rent) +
        Number(bill.original_food_charge ?? bill.food_charge)
      : 0;
  return Math.max(
    0,
    roundMoney(received - Number(bill.total) - Number(bill.refund_amount || 0)),
  );
}

module.exports = {
  dueDate,
  billableDays,
  roundMoney,
  prorate,
  finalCharges,
  refundDue,
};
