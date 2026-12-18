// admin-password.js
// The default admin password comes from the ADMIN_PASSWORD environment variable.
// If it is not set, a random one-time password is generated and printed once to the server log.
import "dotenv/config";
import crypto from "crypto";

let generated = null;

export function hasConfiguredAdminPassword() {
  return Boolean(process.env.ADMIN_PASSWORD);
}

export function getDefaultAdminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  if (!generated) {
    generated = crypto.randomBytes(12).toString("base64url");
    console.warn(
      `⚠️  ADMIN_PASSWORD is not set. Generated a one-time admin password: ${generated}\n` +
      `   Set ADMIN_PASSWORD in your environment to choose your own.`
    );
  }
  return generated;
}
