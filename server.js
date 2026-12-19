require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const bcrypt = require("bcrypt");
const rateLimit = require("express-rate-limit");

const sequelize = require("./config/db");
const { User } = require("./models");

const app = express();
if (process.env.TRUST_PROXY_HOPS) {
    const hops = Number(process.env.TRUST_PROXY_HOPS);
    if (!Number.isInteger(hops) || hops < 0) throw new Error("Invalid TRUST_PROXY_HOPS");
    app.set("trust proxy", hops);
}

// Middleware
app.use(helmet({ contentSecurityPolicy: { directives: { imgSrc: ["'self'", "data:", "blob:"] } } }));
// Only the authenticated complaint submission route accepts a larger JSON photo.
const json = express.json();
app.use((req, res, next) => {
    if (req.method === "POST" && /^\/api\/resident\/complaints\/?$/i.test(req.path)) return next();
    json(req, res, next);
});
app.use(express.static("public"));

// Limit authentication requests
app.use(["/api/auth/login", "/api/auth/signup"], rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    message: { message: "Too many requests. Try again later." }
}));

// API routes
app.use("/api/auth", require("./routes/auth"));
app.use("/api/owner", require("./routes/owner"));
app.use("/api/warden", require("./routes/warden"));
app.use("/api/resident", require("./routes/resident"));
app.use("/api/common", require("./routes/common"));
app.use("/api/food", require("./routes/food"));
app.use("/api/notifications", require("./routes/notifications"));
app.use("/api/rent", require("./routes/rent"));

app.get("/api/health", function (req, res) {
    res.json({ message: "PGMS is running" });
});


// Handle unknown endpoints
app.use(function (req, res) {
    res.status(404).json({
        message: "Endpoint not found"
    });
});

// Error handling
app.use(function (error, req, res, next) {
    console.error(error.message);

    if (error.name === "SequelizeUniqueConstraintError") {
        return res.status(409).json({
            message: "Record already exists"
        });
    }

    if (error.name === "SequelizeValidationError") {
        return res.status(400).json({
            message: "Invalid input"
        });
    }

    if (error.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON" });
    if (error.type === "entity.too.large") return res.status(413).json({ message: "Photo or request is too large" });
    if ([400, 404, 409, 502, 503].includes(error.status)) return res.status(error.status).json({ message: error.message });

    res.status(500).json({
        message: "Internal server error"
    });
});

// Create initial owner
async function createOwner() {
    const owner = await User.findOne({
        where: { role: "owner" }
    });

    if (!owner) {
        await User.create({
            name: process.env.OWNER_NAME,
            email: process.env.OWNER_EMAIL.trim().toLowerCase(),
            password: await bcrypt.hash(
                process.env.OWNER_PASSWORD, 10
            ),
            role: "owner",
            status: "approved"
        });
    }
}

// Start server
async function start() {
    try {
        if (!process.env.DATABASE_URL || !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
            throw new Error("Set DATABASE_URL and a JWT_SECRET of at least 32 characters");
        }
        await sequelize.authenticate();
        console.log("PostgreSQL connected successfully");

        await sequelize.sync();
        await require("./services/migrate")();
        await require("./services/final-rent").reconcileApprovedVacating();
        console.log("Database tables ready");

        await createOwner();
        console.log("Owner account ready");

        if (process.env.DISABLE_INTERNAL_JOBS !== "true") require("./services/jobs").startJobs();

        app.listen(process.env.PORT || 3000, function () {
            console.log(
                "Server running on port " + (process.env.PORT || 3000)
            );
        });

    } catch (error) {
        console.error(error.message);
        process.exit(1);
    }
}

start();
