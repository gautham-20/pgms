require("dotenv").config();
const { Sequelize } = require("sequelize");

// Local PostgreSQL connection (no SSL needed locally)
const sequelize = new Sequelize(process.env.DATABASE_URL, {
    dialect: "postgres",
    logging: false
});

module.exports = sequelize;
