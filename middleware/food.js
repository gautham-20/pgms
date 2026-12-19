const { PG } = require("../models");
// Check food eligibility on the server, not only in the browser.
module.exports = async function (req, res, next) {
  const pg = await PG.findByPk(req.user.pg_id);
  if (
    !pg ||
    pg.food_type === "none" ||
    (req.user.role === "resident" &&
      pg.food_type !== "mandatory" &&
      !req.user.food_opted)
  ) {
    return res
      .status(403)
      .json({ message: "Food facility is not enabled for your account" });
  }
  next();
};
