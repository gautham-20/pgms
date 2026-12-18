const token = sessionStorage.getItem("token");
let role = sessionStorage.getItem("role");
let currentUserId;
let currentFoodType;
let currentFoodCharge = 0;
let currentFoodEnabled;

const content = document.getElementById("content");

// Display messages
function showMessage(message, error = false) {
    const element = document.getElementById("message");

    element.textContent = message;
    element.className = error ? "error" : "";
}


// Common API function
async function api(url, method = "GET", data = null) {
    const options = {
        method: method,
        headers: {
            "Content-Type": "application/json"
        }
    };

    if (token) {
        options.headers.Authorization = "Bearer " + token;
    }

    if (data !== null) {
        options.body = JSON.stringify(data);
    }

    const response = await fetch(url, options);
    const raw = await response.text();
    let result;
    try { result = JSON.parse(raw); } catch { throw new Error(response.ok ? "Invalid server response" : raw.slice(0, 150)); }

    if (!response.ok) {
        throw new Error(result.message || "Request failed");
    }

    return result;
}

// Handle API errors
async function run(action) {
    try {
        await action();
    } catch (error) {
        showMessage(error.message, true);
    }
}

// Create HTML element
function element(tag, text = "") {
    const item = document.createElement(tag);
    item.textContent = text;
    return item;
}

// Display instants in one format, regardless of the viewer's device timezone.
function formatIST(value) {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(date).map(part => [part.type, part.value]));
    return parts.year + "-" + parts.month + "-" + parts.day + ", " + parts.hour + ":" + parts.minute + " IST";
}

const timestampColumns = new Set([
    "createdAt", "updatedAt", "paid_at", "collected_at", "verified_at",
    "rejected_at", "status_changed_at"
]);

// Create button
function button(text, action) {
    const btn = element("button", text);

    btn.type = "button";

    btn.addEventListener("click", function () {
        run(action);
    });

    return btn;
}

// Collect form values
function formData(form) {
    return Object.fromEntries(new FormData(form));
}

// Clear and display page
function page(title) {
    content.textContent = "";
    content.appendChild(element("h2", title));
}

const loginForm = document.getElementById("loginForm");
const signupForm = document.getElementById("signupForm");

if (loginForm) {

    loginForm.addEventListener("submit", function (event) {
        event.preventDefault();

        run(async function () {
            const result = await api(
                "/api/auth/login",
                "POST",
                formData(loginForm)
            );

            sessionStorage.setItem("token", result.token);
            sessionStorage.setItem("role", result.role);
            sessionStorage.setItem("name", result.name);

            location.href = "/dashboard.html";
        });
    });
}

if (signupForm) {

    signupForm.addEventListener("submit", function (event) {
        event.preventDefault();

        run(async function () {
            const result = await api(
                "/api/auth/signup",
                "POST",
                formData(signupForm)
            );

            showMessage(result.message);
            signupForm.reset();
        });
    });

    run(loadPGs);
}

// Load PG options
async function loadPGs() {
    const pgs = await api("/api/auth/pgs");
    const select = document.getElementById("pgSelect");

    pgs.forEach(function (pg) {
        const option = element(
            "option",
            pg.name + " - " + pg.address
        );

        option.value = pg.id;
        option.dataset.foodType = pg.food_type;
        option.dataset.foodCharge = pg.food_charge;
        select.appendChild(option);
    });
    const choice = document.getElementById("foodChoice");
    const preference = signupForm.elements.food_opted;
    const info = document.getElementById("foodPlanInfo");

    function updateFoodChoice() {
        const type = select.selectedOptions[0]?.dataset.foodType;
        const charge = select.selectedOptions[0]?.dataset.foodCharge || 0;
        preference.options[1].textContent = "With Food (+ Rs. " + charge + "/month)";
        const resident = signupForm.elements.role.value === "resident";
        const optional = resident && type === "optional";

        // Only residents in an optional-food PG can choose a meal plan.
        choice.hidden = !optional;
        preference.disabled = !optional;
        preference.required = optional;
        preference.value = "";

        info.hidden = !resident || !["none", "mandatory"].includes(type);
        info.textContent = type === "none" ? "This PG offers accommodation without food only."
            : type === "mandatory" ? "Food is mandatory in this PG (+ Rs. " + charge + "/month)." : "";
    }
    select.addEventListener("change", updateFoodChoice);
    signupForm.elements.role.addEventListener("change", updateFoodChoice);
    signupForm.addEventListener("reset", () => setTimeout(updateFoodChoice, 0));
    updateFoodChoice();
}

// Logout
async function logout() {
    // Remove this account's push endpoint before leaving a shared browser.
    if (token && "serviceWorker" in navigator) {
        try {
            const registration = await navigator.serviceWorker.getRegistration("/sw.js");
            const subscription = await registration?.pushManager.getSubscription();
            if (subscription) {
                try { await api("/api/notifications/subscribe", "DELETE", { endpoint: subscription.endpoint }); }
                finally { await subscription.unsubscribe(); }
            }
        } catch (error) { /* Logout remains available if the push service is offline. */ }
    }
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("role");
    sessionStorage.removeItem("name");

    location.href = "/";
}

// Generate forms dynamically
function createForm(fields, action) {
    const form = element("form");

    fields.forEach(function (field) {
        const label = element("label", field.label);
        let input;

        if (field.options) {
            input = element("select");

            field.options.forEach(function (item) {
                const option = element("option", item.label);
                option.value = item.value;
                input.appendChild(option);
            });

        } else {
            input = element("input");
            input.type = field.type || "text";
            if (field.min !== undefined) input.min = field.min;
            if (field.type === "number") input.step = "0.01";
            if (field.value !== undefined) input.value = field.value;
        }

        input.name = field.name;
        input.required = true;

        label.appendChild(input);
        form.appendChild(label);
    });

    const submit = element("button", "Save");
    submit.type = "submit";

    form.appendChild(submit);

    form.addEventListener("submit", function (event) {
        event.preventDefault();

        run(async function () {
            await action(formData(form));
        });
    });

    content.appendChild(form);
    return form;
}

// Generate tables dynamically
function createTable(rows, columns, actions) {
    if (rows.length === 0) {
        content.appendChild(element("p", "No records found"));
        return;
    }

    const table = element("table");
    const header = element("tr");

    columns.forEach(function (column) {
        header.appendChild(element("th", column));
    });

    if (actions) {
        header.appendChild(element("th", "Actions"));
    }

    table.appendChild(header);

    let currentPage = 0;
    const pageSize = 25;
    function renderRows() {
        while (table.children.length > 1) table.lastChild.remove();
        rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize).forEach(function (record) {
        const row = element("tr");

        columns.forEach(function (column) {
            row.appendChild(
                element("td", timestampColumns.has(column) ? formatIST(record[column]) : record[column] ?? "-")
            );
        });

        if (actions) {
            const cell = element("td");

            actions(record).forEach(function (btn) {
                cell.appendChild(btn);
            });

            row.appendChild(cell);
        }

        table.appendChild(row);
    });

    }
    content.appendChild(table);
    renderRows();
    if (rows.length > pageSize) {
        const controls = element("div");
        const label = element("span");
        const previous = button("Previous", () => { currentPage--; refreshPage(); });
        const next = button("Next", () => { currentPage++; refreshPage(); });
        function refreshPage() {
            previous.disabled = currentPage === 0;
            next.disabled = (currentPage + 1) * pageSize >= rows.length;
            label.textContent = " Page " + (currentPage + 1) + " of " + Math.ceil(rows.length / pageSize) + " ";
            renderRows();
        }
        controls.append(previous, label, next);
        content.appendChild(controls);
        refreshPage();
    }
}

// Send data and refresh page
async function save(url, method, data, refresh) {
    const result = await api(url, method, data);

    showMessage(result.message || "Saved successfully");

    if (refresh) {
        await refresh();
    }
}

// Convert values into dropdown options
function options(values) {
    return values.map(function (value) {
        return { label: value, value: value };
    });
}

// Common dashboard: complaints from everyone in the PG, with "I am also facing this" likes
async function commonBoard() {
    page("Common Dashboard");
    content.appendChild(element("p", "All complaints raised in your PG are visible here. If you face the same issue, click I am also facing this."));

    const complaints = await api("/api/common/complaints");

    if (complaints.length === 0) {
        const empty = element("p", "No complaints reported yet.");
        empty.className = "empty";
        content.appendChild(empty);
        return;
    }

    const board = element("div");
    board.className = "board";

    complaints.forEach(function (complaint) {
        const card = element("article");
        card.className = "issue-card";

        // Title and status badge
        const top = element("div");
        top.className = "issue-top";
        top.appendChild(element("h3", complaint.title));

        const badge = element("span", complaint.status);
        badge.className = "badge " + complaint.status.toLowerCase().replace(" ", "-");
        top.appendChild(badge);
        card.appendChild(top);

        // Description
        const desc = element("p", complaint.description);
        desc.className = "issue-desc";
        card.appendChild(desc);

        // Author, date and like button
        const meta = element("div");
        meta.className = "issue-meta";
        meta.appendChild(element(
            "span",
            "By " + complaint.author + " (" + complaint.author_role + ") · " +
            formatIST(complaint.createdAt)
        ));

        const likeBtn = element(
            "button",
            (complaint.liked ? "You are also facing this (" : "I am also facing this (") +
            complaint.like_count + ")"
        );
        likeBtn.type = "button";
        likeBtn.className = "like-btn" + (complaint.liked ? " liked" : "");
        likeBtn.addEventListener("click", function () {
            run(async function () {
                await api("/api/common/complaints/" + complaint.id + "/like", "POST", {});
                await commonBoard();
            });
        });
        if (role === "resident" && complaint.author_id !== currentUserId && complaint.status !== "Fixed") meta.appendChild(likeBtn);
        card.appendChild(element("p", "PG: " + complaint.pg + " | Affected: " + (complaint.like_count + 1) + " (" + [complaint.author, ...complaint.affected].join(", ") + ")"));
        if (complaint.escalated) card.appendChild(element("p", "Escalated to owner"));
        if (role === "resident" && complaint.author_id === currentUserId && complaint.status === "Awaiting Confirmation") {
            card.appendChild(button("Fixed", () => confirmComplaint(complaint.id, true, commonBoard)));
            card.appendChild(button("Not Fixed", () => confirmComplaint(complaint.id, false, commonBoard)));
        }
        if (role === "warden" && ["Reported", "In Progress"].includes(complaint.status)) {
            card.appendChild(button(complaint.status === "Reported" ? "Start" : "Fixed", () => save("/api/warden/complaints/" + complaint.id, "PATCH", { status: complaint.status === "Reported" ? "In Progress" : "Fixed" }, commonBoard)));
        }
        card.appendChild(meta);
        board.appendChild(card);
    });

    content.appendChild(board);
}

// Manage PGs
async function ownerPGs() {
    page("Manage PGs");

    createForm([
        { name: "name", label: "PG Name" },
        { name: "address", label: "Address" },
        { name: "food_charge", label: "Monthly Food Charge (Rs.)", type: "number", min: 0, value: 2000 },
        { name: "food_type", label: "Food Facility", options: [{ label: "With Food (Optional)", value: "optional" }, { label: "With Food (Mandatory)", value: "mandatory" }, { label: "Without Food", value: "none" }] }
    ], async function (data) {
        await save("/api/owner/pgs", "POST", data, ownerPGs);
    });

    const pgs = await api("/api/owner/pgs");

    createTable(pgs, ["id", "name", "address", "food_type", "food_charge"], function (pg) {
        return [
            button("Edit", function () { return editPG(pg); }),
            button("Rooms", function () {
                return ownerRooms(pg.id);
            }),

            button("Wardens", function () {
                return ownerWardens(pg.id);
            }),

            button("Monitor", function () {
                return ownerMonitor(pg.id);
            }),
            button("Rent Bills", function () { return ownerBills(pg.id); })
        ];
    });
}

function editPG(pg) {
    page("Edit PG");
    const form = createForm([
        { name: "name", label: "PG Name" },
        { name: "address", label: "Address" },
        { name: "food_charge", label: "Monthly Food Charge (Rs.)", type: "number", min: 0, value: 2000 },
        { name: "food_type", label: "Food Facility", options: [
            { label: "Without Food", value: "none" }, { label: "With Food (Mandatory)", value: "mandatory" },
            { label: "With Food (Optional)", value: "optional" }
        ] }
    ], data => save("/api/owner/pgs/" + pg.id, "PATCH", data, ownerPGs));
    form.elements.name.value = pg.name;
    form.elements.address.value = pg.address;
    form.elements.food_type.value = pg.food_type;
    form.elements.food_charge.value = pg.food_charge;
}

// Manage rooms
async function ownerRooms(pgId) {
    page("Manage Rooms");

    createForm([
        { name: "room_number", label: "Room Number" },
        {
            name: "capacity",
            label: "Sharing Capacity",
            options: options([1, 2, 3, 4])
        },
        { name: "rent", label: "Rent per Resident", type: "number" }

    ], async function (data) {
        data.pg_id = pgId;

        await save("/api/owner/rooms", "POST", data, function () {
            return ownerRooms(pgId);
        });
    });

    const rooms = await api("/api/owner/rooms/" + pgId);

    createTable(rooms, ["id", "room_number", "capacity", "rent"], function (room) {
        return [button("Edit", function () {
            page("Edit Room");
            const form = createForm([
                { name: "room_number", label: "Room Number" },
                { name: "capacity", label: "Sharing Capacity", options: options([1, 2, 3, 4]) },
                { name: "rent", label: "Rent per Resident", type: "number" }
            ], data => save("/api/owner/rooms/" + room.id, "PATCH", data, () => ownerRooms(pgId)));
            form.elements.room_number.value = room.room_number;
            form.elements.capacity.value = room.capacity;
            form.elements.rent.value = room.rent;
        })];
    });
}

async function ownerBills(pgId) {
    page("Rent Bills");
    content.appendChild(button("Generate This Month's Bills", () => save("/api/rent/pgs/" + pgId + "/generate", "POST", {}, () => ownerBills(pgId))));
    const bills = await api("/api/rent/pgs/" + pgId);
    bills.forEach(decorateBill);
    createTable(bills, ["month", "due_date", "resident", "room_rent", "food_charge", "total", "status", "collector", "method", "reference", "collected_at", "paid_at"], bill => {
        if (["pending", "disputed"].includes(bill.status)) return [button("Record Collection", () => collectionForm(bill, () => ownerBills(pgId)))];
        if (bill.status === "collected") return [
            button("Verify", () => reviewCollection(bill, "verified", () => ownerBills(pgId))),
            button("Reject", () => reviewCollection(bill, "rejected", () => ownerBills(pgId)))
        ];
        return [];
    });
    showCollectionHistory(bills);
}

function decorateBill(bill) {
    bill.resident = bill.user?.name || "-";
    const attempts = (bill.collections || []).slice().sort((a, b) => new Date(b.collected_at) - new Date(a.collected_at));
    const latest = attempts.find(item => item.status === "collected" || item.status === "verified") || attempts[0];
    bill.collector = latest?.collector?.name || "-";
    bill.method = latest?.method || "-";
    bill.reference = latest?.reference || "-";
    bill.collected_at = latest?.collected_at || null;
    if (bill.status === "paid") bill.status = "paid (older record)";
    return bill;
}

function showCollectionHistory(bills) {
    bills.forEach(bill => {
        const attempts = (bill.collections || []).slice().sort((a, b) => new Date(b.collected_at) - new Date(a.collected_at));
        if (!attempts.length) return;
        content.appendChild(element("h3", "Collection history: " + bill.resident + " / " + bill.month));
        attempts.forEach(item => content.appendChild(element("p",
            formatIST(item.collected_at) + " · Rs. " + item.amount + " · " + item.method
            + " · " + (item.reference || "No reference") + " · " + item.status
            + " · Collected by " + (item.collector?.name || "Unknown")
            + (item.verified_at ? " · Verified " + formatIST(item.verified_at) : "")
            + (item.rejected_at ? " · Rejected " + formatIST(item.rejected_at) : "")
            + (item.rejection_reason ? " · Reason: " + item.rejection_reason : "")
        )));
    });
}

function collectionForm(bill, refresh) {
    page("Record Rent Collection: " + bill.resident + " / " + bill.month);
    content.appendChild(element("p", "Record the full amount only: Rs. " + bill.total + ". Warden collections require owner verification; direct owner receipts are final."));
    const form = createForm([
        { name: "amount", label: "Amount received", type: "number" },
        { name: "method", label: "Method", options: [
            { label: "Cash", value: "cash" }, { label: "UPI", value: "upi" }, { label: "Bank transfer", value: "bank_transfer" }
        ] },
        { name: "reference", label: "Transaction or receipt reference" }
    ], data => save("/api/rent/bills/" + bill.id + "/collect", "POST", data, refresh));
    form.elements.amount.value = bill.total;
}

function reviewCollection(bill, status, refresh) {
    const collection = bill.collections.find(item => item.status === "collected");
    if (!collection) throw new Error("No collection awaiting verification");
    let reason;
    if (status === "rejected") {
        reason = prompt("Why is this collection being rejected?");
        if (reason === null) return;
        if (!reason.trim()) throw new Error("A rejection reason is required");
    } else if (!confirm("Verify this collection against the cash or bank record?")) return;
    return save("/api/rent/collections/" + collection.id, "PATCH", { status, reason }, refresh);
}

async function wardenBills() {
    page("Rent Collections");
    const bills = await api("/api/rent/assigned");
    bills.forEach(decorateBill);
    createTable(bills, ["month", "resident", "total", "status", "collector", "method", "reference", "collected_at"], bill =>
        ["pending", "disputed"].includes(bill.status) ? [button("Record Collection", () => collectionForm(bill, wardenBills))] : []);
    showCollectionHistory(bills);
}

// Manage wardens
async function ownerWardens(pgId) {
    page("Manage Wardens");

    const wardens = await api("/api/owner/wardens/" + pgId);

    createTable(wardens, ["name", "email", "status"], function (warden) {

        function update(status) {
            return save(
                "/api/owner/wardens/" + warden.id,
                "PATCH",
                { status: status },
                function () {
                    return ownerWardens(pgId);
                }
            );
        }

        if (warden.status === "pending") {
            return [
                button("Approve", function () {
                    return update("approved");
                }),

                button("Reject", function () {
                    return update("rejected");
                })
            ];
        }

        if (warden.status === "approved") {
            return [
                button("Deactivate", function () {
                    return update("inactive");
                })
            ];
        }

        return [];
    });
}

// Monitor PG complaints and feedback
async function ownerMonitor(pgId) {
    page("PG Monitoring");

    const data = await api("/api/owner/monitor/" + pgId);

    content.appendChild(element("h3", "Complaints"));

    createTable(data.complaints, ["title", "description", "status", "closure_reason"], complaint => {
        if (complaint.status !== "Awaiting Confirmation" || complaint.user?.status !== "inactive") return [];
        return [button("Close former resident complaint", () => {
            const reason = prompt("Record why the repair is confirmed:");
            if (reason && reason.trim()) return save("/api/owner/complaints/" + complaint.id + "/close", "PATCH", { reason }, () => ownerMonitor(pgId));
        })];
    });
    content.appendChild(element("h3", "Notice Board"));
    createTable(data.announcements, ["message", "createdAt"]);

    content.appendChild(element("h3", "Food Feedback"));

    createTable(data.feedbacks, [
        "rating", "comment", "week"
    ]);
}

// Manage residents
async function wardenResidents() {
    page("Manage Residents");

    const residents = await api("/api/warden/residents");
    const rooms = await api("/api/warden/rooms");

    residents.forEach(function (resident) {
        const room = rooms.find(r => r.id === resident.room_id);
        const withFood = currentFoodType === "mandatory" || (currentFoodType === "optional" && resident.food_opted);
        resident.food = withFood ? "With Food" : "Without Food";
        resident.monthly_rent = room ? Number(room.rent) + (withFood ? currentFoodCharge : 0) : "-";
    });
    createTable(residents, [
        "name", "email", "status", "room_id", "food", "monthly_rent"
    ], function (resident) {

        if (resident.status === "approved" && currentFoodType === "optional") {
            return [button(resident.food_opted ? "Change to Without Food" : "Change to With Food", function () {
                if (!confirm("Change food preference? Existing bills remain unchanged; the new rate applies to future bills.")) return;
                return save("/api/warden/residents/" + resident.id + "/food", "PATCH", { food_opted: !resident.food_opted }, wardenResidents);
            })];
        }
        if (resident.status !== "pending") {
            return [];
        }

        return [
            button("Allocate Room", function () {
                page("Allocate Room - " + resident.name);

                if (rooms.length === 0) {
                    content.appendChild(element("p", "No rooms available"));
                    return;
                }

                const allocationForm = createForm([
                    {
                        name: "room_id",
                        label: "Select Room",
                        options: rooms.map(function (room) {
                            return {
                                label: room.room_number,
                                value: room.id
                            };
                        })
                    },
                    ...(currentFoodType === "optional" ? [{ name: "food_opted", label: "Confirm resident food preference", options: [{ label: "With Food", value: "true" }, { label: "Without Food", value: "false" }] }] : [])
                ], async function (data) {
                    if (data.food_opted !== undefined) data.food_opted = data.food_opted === "true";
                    data.status = "approved";

                    await save(
                        "/api/warden/residents/" + resident.id,
                        "PATCH", data, wardenResidents
                    );
                });
                if (allocationForm.elements.food_opted) allocationForm.elements.food_opted.value = String(resident.food_opted);
            }),

            button("Reject", function () {
                return save(
                    "/api/warden/residents/" + resident.id,
                    "PATCH",
                    { status: "rejected" },
                    wardenResidents
                );
            })
        ];
    });
}

// View room occupancy
async function wardenRooms() {
    page("Room Availability");

    const rooms = await api("/api/warden/rooms");
    const residents = await api("/api/warden/residents");

    rooms.forEach(function (room) {
        room.occupied = residents.filter(function (resident) {
            return resident.room_id === room.id
                && resident.status === "approved";
        }).length;

        room.available = room.capacity - room.occupied;
    });

    createTable(rooms, [
        "room_number", "capacity", "occupied",
        "available", "rent"
    ]);
}

// Manage complaints
async function wardenComplaints() {
    page("Maintenance Complaints");

    const complaints = await api("/api/warden/complaints");

    createTable(complaints, [
        "title", "description", "status"
    ], function (complaint) {

        function update(status) {
            return save(
                "/api/warden/complaints/" + complaint.id,
                "PATCH",
                { status: status },
                wardenComplaints
            );
        }

        if (complaint.status === "Reported") {
            return [
                button("Start", function () {
                    return update("In Progress");
                })
            ];
        }

        if (complaint.status === "In Progress") {
            return [
                button("Fixed", function () {
                    return update("Fixed");
                })
            ];
        }

        return [];
    });
}

// Manage food menu
async function wardenMenu() {
    page("Food Menu");

    createForm([
        {
            name: "day",
            label: "Day",
            options: options([
                "Monday", "Tuesday", "Wednesday",
                "Thursday", "Friday", "Saturday", "Sunday"
            ])
        },
        { name: "breakfast", label: "Breakfast" },
        { name: "lunch", label: "Lunch" },
        { name: "dinner", label: "Dinner" }

    ], async function (data) {
        await save(
            "/api/warden/menus", "POST", data, wardenMenu
        );
    });

    const menus = await api("/api/warden/menus");

    createTable(menus, [
        "day", "breakfast", "lunch", "dinner"
    ]);
}

// View weekly feedback
async function wardenFeedback() {
    page("Food Feedback");

    const feedbacks = await api("/api/warden/feedbacks");

    createTable(feedbacks, [
        "rating", "comment", "week"
    ]);
}

// Publish announcements
async function wardenAnnouncement() {
    page("Announcements");
    content.appendChild(element("h3", "Publish Announcement"));

    createForm([
        { name: "message", label: "Announcement" }

    ], async function (data) {
        await save(
            "/api/warden/announcements",
            "POST", data, wardenAnnouncement
        );
    });
    content.appendChild(element("h3", "Notice Board"));
    const announcements = await api("/api/warden/announcements");
    createTable(announcements, ["message", "createdAt"]);
}

// Manage vacating requests
async function wardenVacating() {
    page("Vacating Requests");

    const residents = await api("/api/warden/residents");

    const requests = residents.filter(function (resident) {
        return resident.vacating_status;
    });

    createTable(requests, [
        "name", "room_id", "vacating_date", "vacating_status"

    ], function (resident) {

        function update(status) {
            return save(
                "/api/warden/vacating/" + resident.id,
                "PATCH",
                { status: status },
                wardenVacating
            );
        }

        if (resident.vacating_status === "pending") {
            return [
                button("Approve", function () {
                    return update("approved");
                }),

                button("Reject", function () {
                    return update("rejected");
                })
            ];
        }

        if (resident.vacating_status === "approved") {
            return [
                button("Checkout", function () {
                    return save(
                        "/api/warden/checkout/" + resident.id,
                        "PATCH", {}, wardenVacating
                    );
                })
            ];
        }

        return [];
    });
}

// View resident profile
async function residentProfile() {
    page("My Profile");

    const user = await api("/api/resident/profile");

    const details = {
        Name: user.name,
        Email: user.email,
        PG: user.pg?.name || "-",
        Room: user.room?.room_number || "-",
        "Room Rent": user.room?.rent ?? "-",
        "Food Facility": (user.pg?.food_type === "mandatory" || (user.pg?.food_type === "optional" && user.food_opted)) ? "With Food" : "Without Food",
        "Food Charge": (user.pg?.food_type === "mandatory" || (user.pg?.food_type === "optional" && user.food_opted)) ? Number(user.pg?.food_charge || 0) : 0,
        "Current Monthly Rate (future bills)": user.room ? Number(user.room.rent) + ((user.pg?.food_type === "mandatory" || (user.pg?.food_type === "optional" && user.food_opted)) ? Number(user.pg?.food_charge || 0) : 0) : "-",
        Vacating: user.vacating_status || "Not requested"
    };

    Object.keys(details).forEach(function (key) {
        content.appendChild(
            element("p", key + ": " + details[key])
        );
    });
}

async function residentBills() {
    page("My Rent Bills");
    const bills = await api("/api/rent/mine");
    bills.forEach(decorateBill);
    createTable(bills, ["month", "due_date", "room_rent", "food_charge", "total", "status", "collector", "method", "reference", "collected_at", "paid_at"]);
    showCollectionHistory(bills);
}

// Register and view complaints
async function residentComplaints() {
    page("My Complaints");

    createForm([
        { name: "title", label: "Complaint Title" },
        { name: "description", label: "Description" }

    ], async function (data) {
        await save(
            "/api/resident/complaints",
            "POST", data, residentComplaints
        );
    });

    const complaints = await api("/api/resident/complaints");

    createTable(complaints, [
        "title", "description", "status"

    ], function (complaint) {

        if (complaint.status === "Awaiting Confirmation") return [button("Fixed", () => confirmComplaint(complaint.id, true, residentComplaints)), button("Not Fixed", () => confirmComplaint(complaint.id, false, residentComplaints))];
        if (complaint.status === "Reported") {
            return [
                button("Delete", function () {
                    return save(
                        "/api/resident/complaints/" + complaint.id,
                        "DELETE", null, residentComplaints
                    );
                })
            ];
        }

        return [];
    });
}

// View food menu
async function residentMenu() {
    page("Food Menu");

    const menus = await api("/api/resident/menus");

    createTable(menus, [
        "day", "breakfast", "lunch", "dinner"
    ]);
}

// Submit weekly feedback
async function residentFeedback() {
    page("Weekly Food Feedback");

    createForm([
        {
            name: "rating",
            label: "Rating",
            options: options([1, 2, 3, 4, 5])
        },
        { name: "comment", label: "Feedback" }

    ], async function (data) {
        await save(
            "/api/resident/feedbacks",
            "POST", data, residentFeedback
        );
    });

    const feedbacks = await api("/api/resident/feedbacks");

    createTable(feedbacks, [
        "rating", "comment", "week"
    ]);
}

// View announcements
async function residentAnnouncements() {
    page("Announcements");

    const announcements = await api(
        "/api/resident/announcements"
    );

    createTable(announcements, [
        "message", "createdAt"
    ]);
}

// Use Indian Standard Time, matching the server's date validation.
function todayIST() {
    return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

// Submit vacating request
function residentVacating() {
    page("Request to Vacate");

    const form = createForm([
        { name: "date", label: "Vacating Date", type: "date", min: todayIST() }

    ], async function (data) {
        if (!data.date || data.date < todayIST()) {
            throw new Error("Select today or a future vacating date");
        }
        await save(
            "/api/resident/vacating",
            "POST", data, residentProfile
        );
    });
    const dateInput = form.elements.date;
    // Refresh the limit if the page stays open past midnight.
    dateInput.addEventListener("focus", function () {
        dateInput.min = todayIST();
    });
}

function confirmComplaint(id, fixed, refresh) {
    return save("/api/resident/complaints/" + id + "/confirm", "PATCH", { fixed }, refresh);
}

async function residentFood() {
    page("Food Skipping");
    const data = await api("/api/food/mine");
    content.appendChild(element("p", "Meal preferences for " + data.date + " (deadline: 9 PM IST today)"));
    if (data.closed) { content.appendChild(element("p", "Submissions closed")); return; }
    const form = element("form");
    const inputs = {};
    ["breakfast", "lunch", "dinner"].forEach(function (meal) {
        const label = element("label", "Skip " + meal + " ");
        const input = element("input");
        input.type = "checkbox";
        input.checked = !!data.record?.[meal];
        inputs[meal] = input;
        label.appendChild(input);
        form.appendChild(label);
    });
    form.appendChild(button("Save preferences", () => save("/api/food/mine", "POST", {
        breakfast: inputs.breakfast.checked, lunch: inputs.lunch.checked, dinner: inputs.dinner.checked
    }, residentFood)));
    content.appendChild(form);
}

async function wardenFood() {
    page("Food Skipping Summary");
    content.appendChild(element("p", "Expected meals: residents without a submission are counted as attending."));
    const rows = await api("/api/food/summary");
    createTable(rows, ["date", "residents", "submitted", "breakfast", "lunch", "dinner"]);
}

const seenNotifications = new Set();

let toastTimer;

// Display notification popup
function showToast(message) {
    const toast = document.getElementById("toast");

    toast.textContent = message;
    toast.hidden = false;

    clearTimeout(toastTimer);

    toastTimer = setTimeout(function () {
        toast.hidden = true;
    }, 5000);
}

// Load unread notifications
async function loadNotifications() {
    const notifications = await api("/api/notifications");

    const list = document.getElementById("notificationList");
    const btn = document.getElementById("notificationBtn");
    const count = document.getElementById("notificationCount");

    list.textContent = "";

    count.hidden = notifications.length === 0;
    count.textContent = notifications.length > 99 ? "99+" : String(notifications.length);
    btn.setAttribute("aria-label", "Notifications, " + notifications.length + " unread");

    const newMessages = [];

    notifications.forEach(function (notification) {

        if (!seenNotifications.has(notification.id)) {
            seenNotifications.add(notification.id);
            newMessages.push(notification.message);
        }

        list.appendChild(element("p", notification.message + " · " + formatIST(notification.createdAt)));

        list.appendChild(button("Mark as Read", async function () {
            await api(
                "/api/notifications/" + notification.id,
                "PATCH"
            );

            await loadNotifications();
        }));

        list.appendChild(element("hr"));
    });

    if (newMessages.length > 0) {
        showToast(newMessages.join(" | "));
    }

    if (notifications.length === 0) {
        list.appendChild(element("p", "No unread notifications"));
    }
}

// Dashboard navigation
function navigation(label, action) {
    document.getElementById("navigation")
        .appendChild(button(label, action));
}

function changePassword() {
    page("Change Password");
    createForm([{ name: "current_password", label: "Current password", type: "password" }, { name: "new_password", label: "New password", type: "password" }], async data => {
        const result = await api("/api/auth/password", "PATCH", data);
        alert(result.message);
        await logout();
    });
}

// Initialize dashboard
async function dashboard() {

    if (!token) {
        location.href = "/";
        return;
    }

    // Verify current session
    const user = await api("/api/auth/me");
    role = user.role;
    currentUserId = user.id;
    currentFoodType = user.food_type;
    currentFoodCharge = Number(user.food_charge);
    currentFoodEnabled = user.food_enabled;

    document.getElementById("welcome").textContent =
        "Welcome, " + user.name + " (" + user.role + ")";

    document.getElementById("logoutBtn")
        .addEventListener("click", logout);

    if (user.status !== "inactive" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window) {
        try {
          const key = await api("/api/notifications/push-key");
          if (key.publicKey) {
            const pushBtn = document.getElementById("pushBtn");
            const existingRegistration = await navigator.serviceWorker.getRegistration("/sw.js");
            const existingSubscription = await existingRegistration?.pushManager.getSubscription();
            if (existingSubscription) await api("/api/notifications/subscribe", "POST", existingSubscription.toJSON());
            else pushBtn.hidden = false;
            pushBtn.addEventListener("click", () => run(async () => {
                if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") {
                    throw new Error("Browser notification permission was not granted");
                }
                await navigator.serviceWorker.register("/sw.js");
                // Registration can finish before the worker is active.
                const activeRegistration = await navigator.serviceWorker.ready;
                const old = await activeRegistration.pushManager.getSubscription();
                const subscription = old || await activeRegistration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64Key(key.publicKey) });
                await api("/api/notifications/subscribe", "POST", subscription.toJSON());
                showMessage("Browser alerts enabled");
                pushBtn.hidden = true;
            }));
          }
        } catch (error) { console.error("Browser push:", error.message); }
    }

    if (user.status === "inactive") {
        document.getElementById("notificationBtn").hidden = true;
        navigation("Rent History", residentBills);
        navigation("Change Password", changePassword);
        await residentBills();
        return;
    }

    // Common dashboard is the first tab for every role
    navigation("Common Dashboard", commonBoard);

    if (user.role === "owner") {
        navigation("Manage PGs", ownerPGs);

        await commonBoard();

    } else if (user.role === "warden") {
        navigation("Announcements", wardenAnnouncement);
        navigation("Rent Collections", wardenBills);
        navigation("Residents", wardenResidents);
        navigation("Rooms", wardenRooms);
        navigation("Complaints", wardenComplaints);
        if (currentFoodEnabled) navigation("Menu", wardenMenu);
        if (currentFoodEnabled) navigation("Feedback", wardenFeedback);

        navigation("Vacating", wardenVacating);
        if (currentFoodEnabled) navigation("Food Skipping Summary", wardenFood);

        await commonBoard();

    } else if (user.role === "resident") {
        navigation("Notice Board", residentAnnouncements);
        navigation("Profile", residentProfile);
        navigation("Rent Bills", residentBills);
        navigation("Complaints", residentComplaints);
        if (currentFoodEnabled) navigation("Menu", residentMenu);
        if (currentFoodEnabled) navigation("Feedback", residentFeedback);

        navigation("Vacate", residentVacating);
        if (currentFoodEnabled) navigation("Food Skipping", residentFood);

        await commonBoard();
    }

    navigation("Change Password", changePassword);
    document.getElementById("notificationBtn")
        .addEventListener("click", function () {
            const panel = document.getElementById("notificationPanel");
            panel.hidden = !panel.hidden;
            document.getElementById("notificationBtn").setAttribute("aria-expanded", String(!panel.hidden));
        });

    await loadNotifications();

    // Check notifications every five seconds
    setInterval(function () {
        run(async function () {
            await loadNotifications();
            if (role === "resident" || role === "warden") {
                const me = await api("/api/auth/me");
                if (me.status === "inactive" || Boolean(me.food_enabled) !== currentFoodEnabled || Number(me.food_charge) !== currentFoodCharge) location.reload();
            }
        });
    }, 5000);
}

// Run only on dashboard page
if (content) {
    dashboard().catch(function (error) {
        showMessage(error.message, true);

        document.getElementById("logoutBtn")
            .addEventListener("click", logout);
    });
}

function base64Key(key) {
    const base64 = (key + "=".repeat((4 - key.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}
