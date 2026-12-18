const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { schedule } = require("../services/food");

test("IST meal deadline crosses the calendar day correctly", () => {
    assert.deepEqual(schedule(new Date("2026-12-17T15:29:00Z")), { today: "2026-12-17", tomorrow: "2026-12-18", hour: 20 });
    assert.deepEqual(schedule(new Date("2026-12-17T15:31:00Z")), { today: "2026-12-17", tomorrow: "2026-12-18", hour: 21 });
});

test("browser timestamps display IST, including a midnight date rollover", () => {
    const source = fs.readFileSync(require("node:path").join(__dirname, "../public/script.js"), "utf8");
    const context = { sessionStorage: { getItem: () => null }, document: { getElementById: () => null } };
    vm.createContext(context);
    vm.runInContext(source, context);
    assert.equal(vm.runInContext('formatIST("2026-12-17T09:26:10.742Z")', context), "2026-12-17, 14:56 IST");
    assert.equal(vm.runInContext('formatIST("2026-12-17T20:30:00Z")', context), "2026-12-18, 02:00 IST");
    assert.equal(vm.runInContext('formatIST(null)', context), "-");
});

test("model order has no foreign-key cycle on a fresh database", () => {
    const result = execFileSync(process.execPath, ["-e",
        "const db=require('./config/db');require('./models');if(!db.modelManager.getModelsTopoSortedByForeignKey())process.exit(1)"],
        { cwd: require("node:path").join(__dirname, ".."), env: { ...process.env, DATABASE_URL: "postgres://test:test@127.0.0.1:5432/test", DB_SSL: "false" } });
    assert.ok(result);
});

test("PG rules under concurrent API requests (requires a disposable TEST_DATABASE_URL)", { skip: !process.env.TEST_DATABASE_URL }, async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    process.env.JWT_SECRET = "test-only-secret-of-at-least-thirty-two-characters";
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const sequelize = require("../config/db");
    const { PG, User, Room, Feedback, RentBill, RentCollection, FoodSkipping } = require("../models");
    const unique = crypto.randomUUID();
    const app = express();
    app.use(express.json());
    app.use("/api/owner", require("../routes/owner"));
    app.use("/api/warden", require("../routes/warden"));
    app.use("/api/rent", require("../routes/rent"));
    app.use("/api/food", require("../routes/food"));
    app.use((err, req, res, next) => res.status(err.name === "SequelizeUniqueConstraintError" ? 409 : 500).json({ message: err.message }));
    let server;
    try {
        await sequelize.sync();
        await require("../services/migrate")();
        const owner = await User.create({ name: "Owner", email: "owner-" + unique + "@example.test", password: "unused", role: "owner", status: "approved" });
        const pg = await PG.create({ name: "Test PG", address: "Test", owner_id: owner.id });
        const warden = await User.create({ name: "Warden", email: "warden-" + unique + "@example.test", password: "unused", role: "warden", status: "approved", pg_id: pg.id });
        const room = await Room.create({ pg_id: pg.id, room_number: "101", capacity: 1, rent: 5000 });
        const residents = await Promise.all([1, 2].map(i => User.create({ name: "Resident " + i, email: "resident-" + i + "-" + unique + "@example.test", password: "unused", role: "resident", status: "pending", pg_id: pg.id })));
        server = app.listen(0, "127.0.0.1");
        await new Promise(resolve => server.once("listening", resolve));
        const base = "http://127.0.0.1:" + server.address().port;
        const send = (path, actorId, data, targetId) => fetch(base + path + targetId, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: "Bearer " + jwt.sign({ id: actorId }, process.env.JWT_SECRET) }, body: JSON.stringify(data) });
        const answers = await Promise.all(residents.map(resident => send("/api/warden/residents/", warden.id, { room_id: room.id, status: "approved" }, resident.id)));
        assert.deepEqual(answers.map(answer => answer.status).sort(), [200, 400]);
        assert.equal(await User.count({ where: { room_id: room.id, status: "approved", role: "resident" } }), 1);
        const pg2 = await PG.create({ name: "Second PG", address: "Test", owner_id: owner.id });
        const applicants = await Promise.all([1, 2].map(i => User.create({ name: "Applicant " + i, email: "applicant-" + i + "-" + unique + "@example.test", password: "unused", role: "warden", status: "pending", pg_id: pg2.id })));
        const wardenAnswers = await Promise.all(applicants.map(person => send("/api/owner/wardens/", owner.id, { status: "approved" }, person.id)));
        assert.deepEqual(wardenAnswers.map(answer => answer.status).sort(), [200, 409]);
        assert.equal(await User.count({ where: { pg_id: pg2.id, role: "warden", status: "approved" } }), 1);
        const resident = await User.findOne({ where: { room_id: room.id, status: "approved" } });
        await assert.rejects(Room.create({ pg_id: pg.id, room_number: "101", capacity: 2, rent: 5000 }));
        const future = schedule(new Date(Date.now() + 3 * 86400000)).today;
        await resident.update({ vacating_date: future, vacating_status: "approved" });
        const earlyCheckout = await send("/api/warden/checkout/", warden.id, {}, resident.id);
        assert.equal(earlyCheckout.status, 409);
        assert.equal((await User.findByPk(resident.id)).status, "approved");
        const rentRequest = (route, actor, method, data) => fetch(base + route, {
            method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + jwt.sign({ id: actor.id }, process.env.JWT_SECRET) },
            ...(data ? { body: JSON.stringify(data) } : {})
        });
        const ownerAvailability = await rentRequest("/api/owner/availability", owner, "GET");
        assert.equal(ownerAvailability.status, 200);
        const ownedGroups = await ownerAvailability.json();
        assert.equal(ownedGroups.find(group => group.id === pg.id).rooms[0].available, 0);
        assert.ok(ownedGroups.some(group => group.id === pg2.id));
        const wardenAvailability = await rentRequest("/api/warden/availability", warden, "GET");
        const assignedGroups = await wardenAvailability.json();
        assert.deepEqual(assignedGroups.map(group => group.id), [pg.id]);
        assert.equal((await rentRequest("/api/owner/availability", warden, "GET")).status, 403);
        assert.equal((await rentRequest("/api/warden/availability", resident, "GET")).status, 403);
        await resident.update({ food_opted: true });
        await FoodSkipping.create({ pg_id: pg.id, user_id: resident.id, date: schedule().tomorrow, breakfast: true, lunch: false, dinner: false });
        const summary = await rentRequest("/api/food/summary", warden, "GET");
        assert.equal(summary.status, 200);
        const tomorrowMeals = (await summary.json())[1];
        assert.equal(tomorrowMeals.residents, 1);
        assert.equal(tomorrowMeals.breakfast, 0);
        assert.equal(tomorrowMeals.lunch, 1);
        assert.equal(tomorrowMeals.details[0].room_number, "101");
        assert.equal(tomorrowMeals.details[0].breakfast, "Skipping");
        const generated = await rentRequest("/api/rent/pgs/" + pg.id + "/generate", owner, "POST", {});
        assert.equal(generated.status, 200);
        const bill = await RentBill.findOne({ where: { user_id: resident.id, pg_id: pg.id } });
        assert.ok(bill);
        // Approve same-day departure after the bill already exists.
        const today = schedule().today;
        await resident.update({ vacating_date: today, vacating_status: "pending" });
        assert.equal((await send("/api/warden/vacating/", warden.id, { status: "approved" }, resident.id)).status, 200);
        await bill.reload();
        const { prorate } = require("../services/billing");
        assert.equal(Number(bill.room_rent), prorate(5000, today.slice(0,7), today, today));
        assert.equal(bill.billing_end, today);
        assert.equal((await send("/api/warden/checkout/", warden.id, {}, resident.id)).status, 409);
        const otherWarden = await User.findOne({ where: { pg_id: pg2.id, role: "warden", status: "approved" } });
        const forbidden = await rentRequest("/api/rent/bills/" + bill.id + "/collect", otherWarden, "POST",
            { amount: bill.total, method: "cash", reference: "Receipt-other" });
        assert.equal(forbidden.status, 403);
        const collected = await rentRequest("/api/rent/bills/" + bill.id + "/collect", warden, "POST",
            { amount: bill.total, method: "cash", reference: "Receipt-" + unique });
        assert.equal(collected.status, 200);
        assert.equal((await send("/api/warden/checkout/", warden.id, {}, resident.id)).status, 409);
        const residentView = await rentRequest("/api/rent/mine", resident, "GET");
        assert.equal((await residentView.json())[0].status, "collected");
        const collection = await RentCollection.findOne({ where: { bill_id: bill.id, status: "collected" } });
        const verified = await rentRequest("/api/rent/collections/" + collection.id, owner, "PATCH", { status: "verified" });
        assert.equal(verified.status, 200);
        assert.equal((await RentBill.findByPk(bill.id)).status, "verified");
        const anotherBill = await RentBill.create({ user_id: resident.id, pg_id: pg.id, month: today.slice(0,7) === "2026-11" ? "2026-10" : "2026-11", room_rent: 5000, food_charge: 0, total: 5000 });
        assert.equal((await rentRequest("/api/rent/bills/" + anotherBill.id + "/collect", warden, "POST", { amount: 5000, method: "cash", reference: "Receipt-2" })).status, 200);
        const disputedCollection = await RentCollection.findOne({ where: { bill_id: anotherBill.id, status: "collected" } });
        assert.equal((await rentRequest("/api/rent/collections/" + disputedCollection.id, owner, "PATCH", { status: "rejected", reason: "Cash handover mismatch" })).status, 200);
        assert.equal((await RentBill.findByPk(anotherBill.id)).status, "disputed");
        assert.equal((await rentRequest("/api/rent/bills/" + anotherBill.id + "/collect", warden, "POST", { amount: 5000, method: "cash", reference: "Receipt-3" })).status, 200);
        assert.equal(await RentCollection.count({ where: { bill_id: anotherBill.id } }), 2);
        await Feedback.create({ user_id: resident.id, pg_id: pg.id, week: "2026-12-14", rating: 4 });
        await assert.rejects(Feedback.create({ user_id: resident.id, pg_id: pg.id, week: "2026-12-14", rating: 3 }));
        assert.equal((await send("/api/warden/checkout/", warden.id, {}, resident.id)).status, 409);
        const lastCollection = await RentCollection.findOne({ where: { bill_id: anotherBill.id, status: "collected" } });
        assert.equal((await rentRequest("/api/rent/collections/" + lastCollection.id, owner, "PATCH", { status: "verified" })).status, 200);
        assert.equal((await send("/api/warden/checkout/", warden.id, {}, resident.id)).status, 200);
        assert.equal((await User.findByPk(resident.id)).status, "inactive");
        assert.equal((await User.findByPk(resident.id)).room_id, null);
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await sequelize.close();
    }
});

 test("Prorated billing uses calendar days and preserves full-month rates for unknown join dates", () => {
    const { prorate, dueDate } = require("../services/billing");
    assert.equal(dueDate("2028-02"), "2028-02-29");
    assert.equal(prorate(6000, "2026-12", "2026-12-25"), 1354.84);
    assert.equal(prorate(6000, "2026-12", null), 6000);
    assert.equal(prorate(6000, "2026-12", "2026-11-25"), 6000);
});
