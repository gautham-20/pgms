const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { User, PG, Notification } = require("../models");
const auth = require("../middleware/auth");

const router = express.Router();

// Register warden or resident
router.post("/signup", async function (req, res) {
  const { name, password, role, pg_id } = req.body || {};
  // Validate name
  if (
    typeof name !== "string" ||
    !/^[A-Za-z]+( [A-Za-z]+)*$/.test(name.trim())
  ) {
    return res.status(400).json({
      message: "Name must contain only alphabets and spaces",
    });
  }
  const email =
    typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";

  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 100 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 254 ||
    typeof password !== "string" ||
    password.length < 8 ||
    Buffer.byteLength(password) > 72 ||
    !/^\d+$/.test(String(pg_id))
  ) {
    return res.status(400).json({
      message: "Provide valid registration details",
    });
  }

  if (!["warden", "resident"].includes(role)) {
    return res.status(400).json({
      message: "Invalid role",
    });
  }

  const pg = await PG.findByPk(pg_id);

  if (!pg) {
    return res.status(404).json({
      message: "PG not found",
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
    where: require("sequelize").where(
      require("sequelize").fn("lower", require("sequelize").col("email")),
      email,
    ),
  });

  if (existing) {
    return res.status(409).json({
      message: "Email already registered",
    });
  }

  const hashed = await bcrypt.hash(password, 10);
  await require("../config/db").transaction(async (transaction) => {
    const currentPG = await PG.findByPk(pg.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!currentPG || currentPG.food_type !== pg.food_type)
      throw Object.assign(
        new Error("PG food plan changed. Reload signup and try again."),
        { status: 409 },
      );
    await User.create(
      {
        name: name.trim(),
        email: email,
        password: hashed,
        role: role,
        pg_id: pg_id,
        food_opted: foodOpted,
      },
      { transaction },
    );

    // Notify the person responsible for approval
    let receiver;

    if (role === "warden") {
      receiver = await User.findByPk(pg.owner_id);
    } else {
      receiver = await User.findOne({
        where: {
          pg_id: pg_id,
          role: "warden",
          status: "approved",
        },
      });
    }

    if (receiver) {
      await Notification.create(
        {
          user_id: receiver.id,
          message: name + " registered as " + role,
        },
        { transaction },
      );
    }
  });
  res.status(201).json({
    message: "Registration successful. Awaiting approval",
  });
});

// Login
router.post("/login", async function (req, res) {
  const { password } = req.body || {};
  const email =
    typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";

  if (
    !email ||
    typeof password !== "string" ||
    Buffer.byteLength(password) > 72
  ) {
    return res.status(400).json({
      message: "Email and password required",
    });
  }

  const user = await User.findOne({
    where: require("sequelize").where(
      require("sequelize").fn("lower", require("sequelize").col("email")),
      email,
    ),
  });

  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({
      message: "Invalid email or password",
    });
  }

  if (
    user.status !== "approved" &&
    !(user.role === "resident" && user.status === "inactive")
  ) {
    return res.status(403).json({
      message: "Account is not approved",
    });
  }

  const token = jwt.sign(
    { id: user.id, version: user.token_version },
    process.env.JWT_SECRET,
    { expiresIn: "1d" },
  );

  res.json({
    message: "Login successful",
    token: token,
    role: user.role,
    name: user.name,
  });
});

// Change password after recovery or at any time; invalidate other sessions.
router.patch("/password", auth(undefined, true), async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (
    typeof current_password !== "string" ||
    Buffer.byteLength(current_password) > 72 ||
    typeof new_password !== "string" ||
    new_password.length < 8 ||
    Buffer.byteLength(new_password) > 72
  )
    return res
      .status(400)
      .json({
        message:
          "Provide a valid current and new password (8–72 bytes for new password)",
      });
  await require("../config/db").transaction(async (transaction) => {
    const user = await User.findByPk(req.user.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!(await bcrypt.compare(current_password, user.password)))
      throw Object.assign(new Error("Current password is incorrect"), {
        status: 409,
      });
    await user.update(
      {
        password: await bcrypt.hash(new_password, 12),
        token_version: user.token_version + 1,
      },
      { transaction },
    );
  });
  res.json({ message: "Password changed. Sign in again." });
});

// Public PG list for registration
router.get("/pgs", async function (req, res) {
  const pgs = await PG.findAll({
    attributes: ["id", "name", "address", "food_type", "food_charge"],
  });

  res.json(pgs);
});

// Current authenticated user
router.get("/me", auth(undefined, true), async function (req, res) {
  const pg = req.user.pg_id ? await PG.findByPk(req.user.pg_id) : null;
  res.json({
    id: req.user.id,
    name: req.user.name,
    role: req.user.role,
    status: req.user.status,
    food_charge: pg?.food_charge ?? 0,
    food_type: pg?.food_type || "none",
    food_enabled:
      !!pg &&
      pg.food_type !== "none" &&
      (req.user.role === "warden" ||
        (req.user.role === "resident" &&
          (pg.food_type === "mandatory" || req.user.food_opted))),
  });
});

module.exports = router;
