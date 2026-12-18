// db.js
import sqlite3pkg from "sqlite3";
import path from "path";
import fs from "fs";

const sqlite3 = sqlite3pkg.verbose();
const DB_PATH = path.join(process.cwd(), "shipping.db");

export const db = new sqlite3.Database(DB_PATH);

export function initDb() {
  db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      password_plain TEXT,
      display_name TEXT NOT NULL,
      email TEXT,
      role TEXT NOT NULL DEFAULT 'user'
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      delivery_address TEXT NOT NULL,
      delivery_date TEXT NOT NULL,
      delivery_time TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS pickups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      pickup_address TEXT NOT NULL,
      pickup_close_time TEXT,
      note TEXT,
      po_number TEXT,
      delivery_name TEXT,
      attachment_path TEXT,
      attachment_name TEXT,
      completed BOOLEAN DEFAULT 0,
      completed_at TEXT,
      FOREIGN KEY(request_id) REFERENCES requests(id)
    )`);

    // Create table to track pickup address usage frequency
    db.run(`CREATE TABLE IF NOT EXISTS pickup_addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      address TEXT UNIQUE NOT NULL,
      name TEXT,
      postal_code TEXT,
      nickname TEXT,
      usage_count INTEGER DEFAULT 1,
      last_used DATETIME DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Create table to track delivery address usage frequency
    db.run(`CREATE TABLE IF NOT EXISTS delivery_addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      address TEXT UNIQUE NOT NULL,
      name TEXT,
      postal_code TEXT,
      nickname TEXT,
      usage_count INTEGER DEFAULT 1,
      last_used DATETIME DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Create table to store delivery completion attachments
    db.run(`CREATE TABLE IF NOT EXISTS delivery_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      attachment_path TEXT NOT NULL,
      attachment_name TEXT NOT NULL,
      uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(request_id) REFERENCES requests(id)
    )`);

    // Safe migrations for existing DBs (ignore errors if already added)
    db.run(`ALTER TABLE requests ADD COLUMN delivery_time TEXT`, () => {});
    db.run(`ALTER TABLE pickups ADD COLUMN note TEXT`, () => {});
    db.run(`ALTER TABLE pickups ADD COLUMN completed BOOLEAN DEFAULT 0`, () => {});
    db.run(`ALTER TABLE pickups ADD COLUMN completed_at TEXT`, () => {});
    db.run(`ALTER TABLE pickups ADD COLUMN po_number TEXT`, () => {});
    db.run(`ALTER TABLE pickups ADD COLUMN delivery_name TEXT`, () => {});
    db.run(`ALTER TABLE pickups ADD COLUMN route_order INTEGER`, () => {});
    db.run(`ALTER TABLE pickups ADD COLUMN pickup_postal_code TEXT`, () => {});
    db.run(`ALTER TABLE pickups ADD COLUMN pickup_name TEXT`, () => {});
    db.run(`ALTER TABLE pickup_addresses ADD COLUMN nickname TEXT`, () => {});
    db.run(`ALTER TABLE delivery_addresses ADD COLUMN nickname TEXT`, () => {});
    db.run(`ALTER TABLE requests ADD COLUMN delivery_attachment_path TEXT`, () => {});
    db.run(`ALTER TABLE requests ADD COLUMN delivery_attachment_name TEXT`, () => {});
    db.run(`ALTER TABLE requests ADD COLUMN request_attachment_path TEXT`, () => {});
    db.run(`ALTER TABLE requests ADD COLUMN request_attachment_name TEXT`, () => {});
    db.run(`ALTER TABLE requests ADD COLUMN delivery_postal_code TEXT`, () => {});
    db.run(`ALTER TABLE requests ADD COLUMN delivery_completed BOOLEAN DEFAULT 0`, () => {});
    db.run(`ALTER TABLE requests ADD COLUMN delivery_completed_at TEXT`, () => {});
    db.run(`ALTER TABLE requests ADD COLUMN completed_at TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN email TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN password_plain TEXT`, () => {});

    // Create indexes for better performance
    db.run(`CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_requests_user_id ON requests(user_id)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_requests_delivery_date ON requests(delivery_date)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_pickups_request_id ON pickups(request_id)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_pickups_completed ON pickups(completed)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_pickups_route_order ON pickups(route_order)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_pickup_addresses_usage ON pickup_addresses(usage_count DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_pickup_addresses_address ON pickup_addresses(address)`);
    
    // Convert existing usernames to lowercase for case-insensitive login
    db.run(`UPDATE users SET username = LOWER(username)`, () => {});

    const uploadsDir = path.join(process.cwd(), "uploads");
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);
  });
}

// ── Users ──────────────────────────────────────────────────────────────────────
export function getUserByUsername(username) {
  return new Promise((resolve, reject) => {
    db.get(`SELECT * FROM users WHERE LOWER(username) = LOWER(?)`, [username], (err, row) =>
      err ? reject(err) : resolve(row)
    );
  });
}

export function getUserById(id) {
  return new Promise((resolve, reject) => {
    db.get(`SELECT * FROM users WHERE id = ?`, [id], (err, row) =>
      err ? reject(err) : resolve(row)
    );
  });
}

// ── Create Request ─────────────────────────────────────────────────────────────
export function insertRequest(userId, deliveryAddress, deliveryPostalCode, deliveryDate, deliveryTime, requestAttachmentPath = null, requestAttachmentName = null) {
  const createdAt = new Date().toISOString();
  return new Promise((resolve, reject) => {
    db.run(
      `INSERT INTO requests (user_id, delivery_address, delivery_postal_code, delivery_date, delivery_time, status, created_at, request_attachment_path, request_attachment_name)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
      [userId, deliveryAddress, deliveryPostalCode || null, deliveryDate, deliveryTime || null, createdAt, requestAttachmentPath, requestAttachmentName],
      function (err) {
        if (err) return reject(err);
        resolve(this.lastID);
      }
    );
  });
}

export function insertPickup(requestId, addr, postalCode, closeTime, note, poNumber, deliveryName, pickupName, attachmentPath, attachmentName) {
  return new Promise((resolve, reject) => {
    db.run(
      `INSERT INTO pickups (request_id, pickup_address, pickup_postal_code, pickup_close_time, note, po_number, delivery_name, pickup_name, attachment_path, attachment_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [requestId, addr, postalCode || null, closeTime || null, note || null, poNumber || null, deliveryName || null, pickupName || null, attachmentPath || null, attachmentName || null],
      function (err) {
        if (err) return reject(err);
        resolve(this.lastID);
      }
    );
  });
}

// Track pickup address usage
export function trackPickupAddress(address, name, postalCode) {
  return new Promise((resolve, reject) => {
    // First, try to update existing address
    db.run(
      `UPDATE pickup_addresses 
       SET usage_count = usage_count + 1, 
           last_used = CURRENT_TIMESTAMP,
           name = COALESCE(?, name),
           postal_code = COALESCE(?, postal_code)
       WHERE address = ?`,
      [name || null, postalCode || null, address],
      function (err) {
        if (err) return reject(err);
        
        // If no rows were updated, insert new address
        if (this.changes === 0) {
          db.run(
            `INSERT INTO pickup_addresses (address, name, postal_code, usage_count, last_used)
             VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP)`,
            [address, name || null, postalCode || null],
            function (err) {
              if (err) return reject(err);
              resolve(this.lastID);
            }
          );
        } else {
          resolve(this.changes);
        }
      }
    );
  });
}

// Get frequently used pickup addresses
export function getFrequentPickupAddresses(limit = 20) {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT address, name, postal_code, nickname, usage_count, last_used
       FROM pickup_addresses 
       ORDER BY usage_count DESC, last_used DESC 
       LIMIT ?`,
      [limit],
      (err, rows) => (err ? reject(err) : resolve(rows))
    );
  });
}

// ── Lists / Details (unchanged) ────────────────────────────────────────────────
export function getAllRequests() {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT r.*, u.display_name AS user_name, u.id AS submitter_id
       FROM requests r
       JOIN users u ON r.user_id = u.id
       ORDER BY r.created_at DESC`,
      [],
      (err, rows) => (err ? reject(err) : resolve(rows))
    );
  });
}

export function getActiveRequests() {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT r.*, u.display_name AS user_name, u.id AS submitter_id
       FROM requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.status = 'ACTIVE'
       ORDER BY r.created_at DESC`,
      [],
      (err, rows) => (err ? reject(err) : resolve(rows))
    );
  });
}

export function getMyRequests(userId) {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT r.*, u.display_name AS user_name, u.id AS submitter_id
       FROM requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.user_id = ?
       ORDER BY r.created_at DESC`,
      [userId],
      (err, rows) => (err ? reject(err) : resolve(rows))
    );
  });
}

// Get completed requests older than specified days
export function getOldCompletedRequests(daysOld = 30) {
  return new Promise((resolve, reject) => {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);
    const cutoffDateStr = cutoffDate.toISOString();
    
    db.all(
      `SELECT r.*, p.attachment_path as pickup_attachment_path, p.attachment_name as pickup_attachment_name
       FROM requests r
       LEFT JOIN pickups p ON r.id = p.request_id
       WHERE r.status = 'COMPLETED' 
       AND r.completed_at < ?
       ORDER BY r.completed_at ASC`,
      [cutoffDateStr],
      (err, rows) => (err ? reject(err) : resolve(rows))
    );
  });
}

// Delete a request and all its related data
export function deleteRequestAndAttachments(requestId) {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      // First, get all attachment paths before deleting
      db.all(
        `SELECT attachment_path FROM pickups WHERE request_id = ? AND attachment_path IS NOT NULL
         UNION
         SELECT delivery_attachment_path FROM requests WHERE id = ? AND delivery_attachment_path IS NOT NULL`,
        [requestId, requestId],
        (err, attachmentRows) => {
          if (err) {
            reject(err);
            return;
          }
          
          const attachmentPaths = attachmentRows.map(row => row.attachment_path).filter(Boolean);
          
          // Delete pickups first (foreign key constraint)
          db.run(`DELETE FROM pickups WHERE request_id = ?`, [requestId], (err) => {
            if (err) {
              reject(err);
              return;
            }
            
            // Delete the request
            db.run(`DELETE FROM requests WHERE id = ?`, [requestId], (err) => {
              if (err) {
                reject(err);
                return;
              }
              
              resolve({ deleted: true, attachmentPaths });
            });
          });
        }
      );
    });
  });
}

export function cancelRequest(requestId, userId) {
  return new Promise((resolve, reject) => {
    db.run(
      `UPDATE requests SET status = 'CANCELED' WHERE id = ? AND user_id = ?`,
      [requestId, userId],
      function (err) {
        if (err) return reject(err);
        resolve(this.changes > 0);
      }
    );
  });
}

export function cancelRequestAny(requestId) {
  return new Promise((resolve, reject) => {
    db.run(
      `UPDATE requests SET status = 'CANCELED' WHERE id = ?`,
      [requestId],
      function (err) {
        if (err) return reject(err);
        resolve(this.changes > 0);
      }
    );
  });
}

export function getRequestWithPickups(requestId, userId) {
  return new Promise((resolve, reject) => {
    db.get(
      `SELECT * FROM requests WHERE id = ? AND user_id = ?`,
      [requestId, userId],
      (err, reqRow) => {
        if (err) return reject(err);
        if (!reqRow) return resolve(null);
        db.all(`SELECT * FROM pickups WHERE request_id = ?`, [requestId], (err2, pRows) =>
          err2 ? reject(err2) : resolve({ request: reqRow, pickups: pRows })
        );
      }
    );
  });
}

export function getRequestWithPickupsAny(requestId) {
  return new Promise((resolve, reject) => {
    db.get(`SELECT * FROM requests WHERE id = ?`, [requestId], (err, reqRow) => {
      if (err) return reject(err);
      if (!reqRow) return resolve(null);
      db.all(`SELECT * FROM pickups WHERE request_id = ?`, [requestId], (err2, pRows) =>
        err2 ? reject(err2) : resolve({ request: reqRow, pickups: pRows })
      );
    });
  });
}

// ── Completion Tracking ──────────────────────────────────────────────────────────
export function markPickupComplete(pickupId, attachmentPath = null, attachmentName = null) {
  const completedAt = new Date().toISOString();
  return new Promise((resolve, reject) => {
    db.run(
      `UPDATE pickups SET completed = 1, completed_at = ?, attachment_path = ?, attachment_name = ? WHERE id = ?`,
      [completedAt, attachmentPath, attachmentName, pickupId],
      function (err) {
        if (err) return reject(err);
        resolve(this.changes > 0);
      }
    );
  });
}

export function markDeliveryComplete(requestId, attachmentPaths = [], attachmentNames = []) {
  const completedAt = new Date().toISOString();
  return new Promise((resolve, reject) => {
    // Start a transaction
    db.serialize(() => {
      db.run('BEGIN TRANSACTION');
      
      // Update the request as completed
      db.run(
        `UPDATE requests SET delivery_completed = 1, delivery_completed_at = ?, completed_at = ? WHERE id = ?`,
        [completedAt, completedAt, requestId],
        function (err) {
          if (err) {
            db.run('ROLLBACK');
            return reject(err);
          }
          
          // Insert all delivery attachments
          if (attachmentPaths.length > 0) {
            let completed = 0;
            let hasError = false;
            
            attachmentPaths.forEach((path, index) => {
              db.run(
                `INSERT INTO delivery_attachments (request_id, attachment_path, attachment_name) VALUES (?, ?, ?)`,
                [requestId, path, attachmentNames[index] || 'Unknown'],
                function (err) {
                  if (err && !hasError) {
                    hasError = true;
                    db.run('ROLLBACK');
                    return reject(err);
                  }
                  
                  completed++;
                  if (completed === attachmentPaths.length && !hasError) {
                    db.run('COMMIT', (err) => {
                      if (err) return reject(err);
                      resolve(true);
                    });
                  }
                }
              );
            });
          } else {
            // No attachments, just commit the completion
            db.run('COMMIT', (err) => {
              if (err) return reject(err);
              resolve(true);
            });
          }
        }
      );
    });
  });
}

export function getDeliveryAttachments(requestId) {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT * FROM delivery_attachments WHERE request_id = ? ORDER BY uploaded_at ASC`,
      [requestId],
      (err, rows) => (err ? reject(err) : resolve(rows))
    );
  });
}

export function getCompletedRequests() {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT r.*, u.display_name AS user_name
       FROM requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.completed_at IS NOT NULL
       ORDER BY r.completed_at DESC`,
      [],
      (err, rows) => (err ? reject(err) : resolve(rows))
    );
  });
}

export function deleteRequest(requestId) {
  return new Promise((resolve, reject) => {
    // First get the attachment paths to delete files
    db.all(
      `SELECT attachment_path FROM pickups WHERE request_id = ? AND attachment_path IS NOT NULL`,
      [requestId],
      (err, rows) => {
        if (err) return reject(err);
        
        // Delete attachment files
        rows.forEach(row => {
          try {
            const filePath = path.join(process.cwd(), row.attachment_path);
            if (fs.existsSync(filePath)) {
              fs.unlinkSync(filePath);
            }
          } catch (e) {
            console.error('Error deleting file:', e);
          }
        });
        
        // Delete database records
        db.run(
          `DELETE FROM pickups WHERE request_id = ?`,
          [requestId],
          (err) => {
            if (err) return reject(err);
            db.run(
              `DELETE FROM requests WHERE id = ?`,
              [requestId],
              function (err) {
                if (err) return reject(err);
                resolve(this.changes > 0);
              }
            );
          }
        );
      }
    );
  });
}

export function deleteOldCompletedRequests() {
  const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  return new Promise((resolve, reject) => {
    // First get the attachment paths to delete files
    db.all(
      `SELECT attachment_path FROM pickups p 
       JOIN requests r ON p.request_id = r.id 
       WHERE r.completed_at < ? AND p.attachment_path IS NOT NULL`,
      [oneWeekAgo],
      (err, rows) => {
        if (err) return reject(err);
        
        // Delete attachment files
        rows.forEach(row => {
          try {
            const filePath = path.join(process.cwd(), row.attachment_path);
            if (fs.existsSync(filePath)) {
              fs.unlinkSync(filePath);
            }
          } catch (e) {
            console.error('Error deleting file:', e);
          }
        });
        
        // Delete database records
        db.run(
          `DELETE FROM pickups WHERE request_id IN (
            SELECT id FROM requests WHERE completed_at < ?
          )`,
          [oneWeekAgo],
          (err) => {
            if (err) return reject(err);
            db.run(
              `DELETE FROM requests WHERE completed_at < ?`,
              [oneWeekAgo],
              function (err) {
                if (err) return reject(err);
                resolve(this.changes);
              }
            );
          }
        );
      }
    );
  });
}

// Track delivery address usage
export function trackDeliveryAddress(address, name = '', postalCode = '', nickname = '') {
  return new Promise((resolve, reject) => {
    const query = `
      INSERT INTO delivery_addresses (address, name, postal_code, nickname, usage_count, last_used)
      VALUES (?, ?, ?, ?, 1, datetime('now'))
      ON CONFLICT(address) DO UPDATE SET
        name = COALESCE(EXCLUDED.name, name),
        postal_code = COALESCE(EXCLUDED.postal_code, postal_code),
        nickname = COALESCE(EXCLUDED.nickname, nickname),
        usage_count = usage_count + 1,
        last_used = datetime('now')
    `;
    
    db.run(query, [address, name, postalCode, nickname], function(err) {
      if (err) {
        reject(err);
      } else {
        resolve(this.lastID);
      }
    });
  });
}

// Get frequent delivery addresses
export function getFrequentDeliveryAddresses(limit = 20) {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT address, name, postal_code, nickname, usage_count 
       FROM delivery_addresses 
       ORDER BY usage_count DESC, address ASC 
       LIMIT ?`,
      [limit],
      (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      }
    );
  });
}

