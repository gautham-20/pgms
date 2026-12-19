// Run once from an external scheduler on an always-available host.
const sequelize = require("../config/db");
const { jobs } = require("./jobs");
(async () => {
  try {
    await sequelize.authenticate();
    await jobs();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();
