const jwt = require("jsonwebtoken");
const { User } = require("../models");

// Verify token and user role
function auth(role) {
    return async function (req, res, next) {
        try {
            const header = req.headers.authorization;

            if (!header || !header.startsWith("Bearer ")) {
                return res.status(401).json({
                    message: "Login required"
                });
            }

            const token = header.split(" ")[1];

            const decoded = jwt.verify(
                token,
                process.env.JWT_SECRET
            );

            const user = await User.findByPk(decoded.id);

            if (!user || user.status !== "approved") {
                return res.status(403).json({
                    message: "Account not approved"
                });
            }

            if (role && user.role !== role) {
                return res.status(403).json({
                    message: "Access denied"
                });
            }

            req.user = user;
            next();

        } catch (error) {
            res.status(401).json({
                message: "Authentication failed"
            });
        }
    };
}

module.exports = auth;