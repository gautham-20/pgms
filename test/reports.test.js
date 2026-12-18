const { test } = require("node:test");
const assert = require("node:assert/strict");
const { roomAvailability, mealSummary } = require("../services/reporting");

test("vacancy uses only matching PG and room and keeps rent", () => {
    const pgs = [{ id: 1, name: "A" }, { id: 2, name: "B" }];
    const rooms = [
        { id: 1, pg_id: 1, room_number: "101", capacity: 2, rent: "5000.00" },
        { id: 2, pg_id: 2, room_number: "101", capacity: 1, rent: "4000.00" }
    ];
    const results = roomAvailability(pgs, rooms, [{ pg_id: 1, room_id: 1 }, { pg_id: 2, room_id: 2 }]);
    assert.deepEqual(results[0].rooms[0], { room_number: "101", capacity: 2, occupied: 1, available: 1, rent: "5000.00", status: "Available" });
    assert.equal(results[1].rooms[0].status, "Full");
    assert.equal(roomAvailability(pgs, rooms, [])[0].rooms[0].available, 2);
    assert.deepEqual(roomAvailability([], [], []), []);
});

test("meal summary keeps dates separate and includes non-submitters as eating", () => {
    const residents = [{ id: 1, name: "Arun", room_id: 10 }, { id: 2, name: "Kumar", room_id: 11 }];
    const records = [{ user_id: 1, date: "2026-12-19", breakfast: true, lunch: false, dinner: true }];
    const dates = ["2026-12-18", "2026-12-19"];
    const rows = mealSummary(residents, records, dates, [{ id: 10, room_number: "101" }]);
    assert.equal(rows[0].submitted, 0);
    assert.equal(rows[0].breakfast, 2);
    assert.equal(rows[1].submitted, 1);
    assert.equal(rows[1].breakfast, 1);
    assert.equal(rows[1].lunch, 2);
    assert.equal(rows[1].dinner, 1);
    assert.deepEqual(rows[1].details[0], { name: "Arun", room_number: "101", submitted: true, breakfast: "Skipping", lunch: "Eating", dinner: "Skipping" });
    assert.equal(rows[1].details[1].breakfast, "Not submitted");
    assert.equal(mealSummary([], [], dates, [])[0].breakfast, 0);
});

test("collection history renders one table including rejected attempts and IST review time", () => {
    const { readFileSync } = require("node:fs");
    const vm = require("node:vm");
    class Node {
        constructor(tag) { this.tag = tag; this.children = []; this.textContent = ""; }
        appendChild(node) { this.children.push(node); return node; }
        append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
    }
    const context = { sessionStorage: { getItem: () => null }, document: { getElementById: () => null, createElement: tag => new Node(tag) } };
    vm.createContext(context);
    // Avoid dashboard initialization; inject an isolated content node.
    const source = readFileSync(require("node:path").join(__dirname, "../public/script.js"), "utf8");
    vm.runInContext(source.replace('const content = document.getElementById("content");', 'let content = null;'), context);
    context.root = new Node("main");
    context.bills = [{ resident: "Arun", month: "2026-12", collections: [
        { amount: 3400, status: "verified", collected_at: "2026-12-17T10:10:00Z", verified_at: "2026-12-17T10:10:00Z", method: "cash", reference: "2" },
        { amount: 3400, status: "rejected", collected_at: "2026-12-17T10:08:00Z", rejected_at: "2026-12-17T10:10:00Z", method: "upi", rejection_reason: "Wrong Bill" }
    ] }];
    vm.runInContext("content = root; showCollectionHistory(bills);", context);
    const table = context.root.children[1].children[0];
    assert.equal(table.children.length, 3);
    assert.equal(table.children[2].children[10].textContent, "Wrong Bill");
    assert.equal(table.children[2].children[7].textContent, "2026-12-17, 15:40 IST");
    assert.equal(table.children[2].children[9].children[0].textContent, "rejected");
});
