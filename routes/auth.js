const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { User, PG, Notification } = require("../models");
const auth = require("../middleware/auth");


const router = express.Router();

// Register warden or resident
router.post("/signup", async function (req, res) {
    const { name, email, password, role, pg_id } = req.body;

    if (!name || !email || !password || password.length < 8) {
        return res.status(400).json({
            message: "Provide valid registration details"
        });
    }

    if (!["warden", "resident"].includes(role)) {
        return res.status(400).json({
            message: "Invalid role"
        });
    }

    const pg = await PG.findByPk(pg_id);

    if (!pg) {
        return res.status(404).json({
            message: "PG not found"
        });
    }

    // Derive the plan from the stored PG, never from a client-supplied plan type.
    let foodOpted = false;
    if (role === "resident") {
        if (pg.food_type === "mandatory") {
            foodOpted = true;
        } else if (pg.food_type === "optional") {
            const preference = req.body.food_opted;
            if (![true, false, "true", "false"].includes(preference)) {
                return res.status(400).json({ message: "Select a food preference" });
            }
            foodOpted = preference === true || preference === "true";
        }
    }

    const existing = await User.findOne({
        where: { email: email }
    });

    if (existing) {
        return res.status(409).json({
            message: "Email already registered"
        });
    }

    await User.create({
        name: name,
        email: email,
        password: await bcrypt.hash(password, 10),
        role: role,
        pg_id: pg_id,
        food_opted: foodOpted
    });

    // Notify the person responsible for approval
    let receiver;

    if (role === "warden") {
        receiver = await User.findByPk(pg.owner_id);
    } else {
        receiver = await User.findOne({
            where: {
                pg_id: pg_id,
                role: "warden",
                status: "approved"
            }
        });
    }

    if (receiver) {
        await Notification.create({
            user_id: receiver.id,
            message: name + " registered as " + role
        });
    }

    res.status(201).json({
        message: "Registration successful. Awaiting approval"
    });
});

// Login
router.post("/login", async function (req, res) {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            message: "Email and password required"
        });
    }

    const user = await User.findOne({
        where: { email: email }
    });

    if (!user || !(await bcrypt.compare(password, user.password))) {
        return res.status(401).json({
            message: "Invalid email or password"
        });
    }

    if (user.status !== "approved") {
        return res.status(403).json({
            message: "Account is not approved"
        });
    }

    const token = jwt.sign(
        { id: user.id },
        process.env.JWT_SECRET,
        { expiresIn: "1d" }
    );

    res.json({
        message: "Login successful",
        token: token,
        role: user.role,
        name: user.name
    });
});

// Public PG list for registration
router.get("/pgs", async function (req, res) {
    const pgs = await PG.findAll({
        attributes: ["id", "name", "address", "food_type"]
    });

    res.json(pgs);
});

// Current authenticated user
router.get("/me", auth(), async function (req, res) {
    const pg = req.user.pg_id ? await PG.findByPk(req.user.pg_id) : null;
    res.json({
        id: req.user.id,
        name: req.user.name,
        role: req.user.role,
        food_type: pg?.food_type || "none",
        food_enabled: !!pg && pg.food_type !== "none" && (req.user.role === "warden" || (req.user.role === "resident" && (pg.food_type === "mandatory" || req.user.food_opted)))
    });
});

module.exports = router;