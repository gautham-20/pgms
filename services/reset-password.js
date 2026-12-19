// Trusted database operator only. Verify the account holder's identity first.
// Generate a random temporary password without putting it in shell history.
const crypto = require("node:crypto");
const bcrypt = require("bcrypt");
const sequelize = require("../config/db");
const { User } = require("../models");
(async () => {
  try {
    const email = String(process.argv[2] || "")
      .trim()
      .toLowerCase();
    if (!email)
      throw new Error("Usage: npm run reset-password -- user@example.com");
    const password = crypto.randomBytes(18).toString("base64url");
    const hash = await bcrypt.hash(password, 12);
    await sequelize.transaction(async (transaction) => {
      const user = await User.findOne({
        where: require("sequelize").where(
          require("sequelize").fn("lower", require("sequelize").col("email")),
          email,
        ),
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!user) throw new Error("Account not found");
      await user.update(
        { password: hash, token_version: user.token_version + 1 },
        { transaction },
      );
    });
    console.log(
      "Replacement password (share privately with verified account holder): " +
        password,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();
