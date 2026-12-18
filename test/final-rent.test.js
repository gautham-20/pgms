const { test } = require("node:test");
const assert = require("node:assert/strict");
const { prorate, billableDays, finalCharges, refundDue } = require("../services/billing");

test("Sam: same-day joining and departure bills exactly one day", () => {
    const month = "2026-12", date = "2026-12-18";
    assert.equal(billableDays(month, date, date), 1);
    assert.equal(prorate(2500, month, date, date), 80.65);
    assert.equal(prorate(2000, month, date, date), 64.52);
    const legacy = { month, room_rent: 1129.03, food_charge: 903.23, total: 2032.26 };
    const adjusted = finalCharges(legacy, date, date);
    assert.equal(adjusted.total, 145.17);
    assert.equal(adjusted.original_room_rent, 1129.03);
    assert.equal(adjusted.original_food_charge, 903.23);
    assert.deepEqual(finalCharges({ ...legacy, ...adjusted }, date, date), adjusted);
});

test("departure only affects final and later months, including leap years", () => {
    assert.equal(billableDays("2028-02", "2028-01-20", "2028-02-29"), 29);
    assert.equal(billableDays("2026-11", "2026-11-20", "2026-12-18"), 11);
    assert.equal(billableDays("2027-01", "2026-12-18", "2026-12-18"), 0);
    assert.equal(prorate(2500, "2026-12", "2026-12-18", null), 1129.03);
    assert.equal(prorate(3100, "2026-12", "2026-11-01", "2026-12-10"), 1000);
});

test("new bills use captured monthly price even if current room rate changes", () => {
    const bill = { month: "2026-12", room_rent: 1129.03, food_charge: 903.23,
        monthly_room_rate: 2500, monthly_food_rate: 2000 };
    assert.equal(finalCharges(bill, "2026-12-18", "2026-12-18").total, 145.17);
});

test("verified overpayment retains payment amount; pending, rejected and unverified collections do not create refund", () => {
    const bill = { status: "verified", total: 145.17, original_room_rent: 1129.03, original_food_charge: 903.23 };
    const receipts = [{ status: "rejected", amount: 2032.26 }, { status: "verified", amount: 2032.26 }];
    assert.equal(refundDue(bill, receipts), 1887.09);
    assert.equal(refundDue({ ...bill, refund_amount: 1887.09 }, receipts), 0);
    assert.equal(refundDue({ ...bill, status: "collected" }, receipts), 0);
    assert.equal(refundDue({ ...bill, status: "pending" }, receipts), 0);
    assert.equal(refundDue({ ...bill, status: "paid" }, []), 1887.09);
    assert.equal(refundDue(bill, [{ status: "verified", amount: 145.17 }]), 0);
});
