// remove-plaintext-passwords.js
// One-off cleanup: deletes the readable password copies (password_plain) that older
// versions of the app stored next to the bcrypt hash. Logins keep working, because
// they only use password_hash.
//
//   node remove-plaintext-passwords.js
//
// Uses MONGODB_URI from .env when set, otherwise the local SQLite database.
import "dotenv/config";

if (process.env.MONGODB_URI) {
  const { connectToMongoDB, getCollection } = await import("./mongodb.js");
  await connectToMongoDB();
  const users = await getCollection("users");
  const result = await users.updateMany(
    { password_plain: { $exists: true } },
    { $unset: { password_plain: "" } }
  );
  console.log(`MongoDB: removed readable passwords from ${result.modifiedCount} user(s).`);
  process.exit(0);
} else {
  const { db, initDb } = await import("./db.js");
  initDb();
  db.run("UPDATE users SET password_plain = NULL WHERE password_plain IS NOT NULL", function (err) {
    if (err) { console.error(err); process.exit(1); }
    console.log(`SQLite: removed readable passwords from ${this.changes} user(s).`);
    process.exit(0);
  });
}
