require("dotenv").config();
const { Sequelize } = require("sequelize");
const fs = require("fs");

// Local PostgreSQL connection (no SSL needed locally)
const sequelize = new Sequelize(process.env.DATABASE_URL, {
  dialect: "postgres",
  logging: false,
  ...(process.env.DB_SSL === "true"
    ? {
        dialectOptions: {
          ssl: {
            rejectUnauthorized: true,
            ...(process.env.DB_CA_FILE
              ? { ca: fs.readFileSync(process.env.DB_CA_FILE, "utf8") }
              : {}),
          },
        },
      }
    : {}),
});

module.exports = sequelize;
