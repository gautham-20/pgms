const jwt = require("jsonwebtoken");
const { User } = require("../models");

// Verify token and user role
function auth(role, allowFormer = false) {
    return async function (req, res, next) {
        try {
            const header = req.headers.authorization;

            if (!header || !header.startsWith("Bearer ")) {
                return res.status(401).json({
                    message: "Login required"
                });
            }

            const token = header.split(" ")[1];

            let decoded;
            try {
                decoded = jwt.verify(token, process.env.JWT_SECRET);
            } catch (error) {
                return res.status(401).json({ message: "Authentication failed" });
            }

            const user = await User.findByPk(decoded.id);

            if (!user || (user.status !== "approved" && !(allowFormer && user.role === "resident" && user.status === "inactive"))) {
                return res.status(403).json({
                    message: "Account not approved"
                });
            }

            if ((decoded.version ?? 0) !== user.token_version) return res.status(401).json({ message: "Session expired. Sign in again." });

            if (role && user.role !== role) {
                return res.status(403).json({
                    message: "Access denied"
                });
            }

            req.user = user;
            next();

        } catch (error) {
            next(error);
        }
    };
}

module.exports = auth;
