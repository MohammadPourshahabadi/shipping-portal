import "dotenv/config";
import { connectToMongoDB } from "./mongodb.js";
import { MongoClient } from 'mongodb';
import path from 'path';
import { fileURLToPath } from 'url';

// Conditionally import better-sqlite3 only if available
let Database;
try {
  Database = (await import('better-sqlite3')).default;
} catch (error) {
  console.log('ℹ️ better-sqlite3 not available - skipping SQLite migration');
  Database = null;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// MongoDB connection configuration
const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.DB_NAME || 'ejwalsh_shipping';

let mongoClient;
let mongoDb;

// Connect to MongoDB
async function connectToMongo() {
  if (!mongoClient) {
    mongoClient = new MongoClient(MONGODB_URI);
    await mongoClient.connect();
    mongoDb = mongoClient.db(DB_NAME);
    console.log('✅ Connected to MongoDB for migration');
  }
  return mongoDb;
}

// Connect to SQLite (only if available)
function connectToSQLite() {
  if (!Database) {
    throw new Error('SQLite not available - better-sqlite3 not installed');
  }
  const dbPath = path.join(__dirname, 'shipping.db');
  const db = new Database(dbPath);
  console.log('✅ Connected to SQLite for migration');
  return db;
}

// Migrate users from SQLite to MongoDB
async function migrateUsers() {
  if (!Database) {
    console.log('ℹ️ Skipping user migration - SQLite not available');
    return;
  }
  
  const sqliteDb = connectToSQLite();
  const mongoDb = await connectToMongo();
  
  try {
    console.log('🔄 Migrating users...');
    
    // Get all users from SQLite
    const users = sqliteDb.prepare('SELECT * FROM users').all();
    console.log(`📊 Found ${users.length} users in SQLite`);
    
    if (users.length === 0) {
      console.log('ℹ️ No users to migrate');
      return;
    }
    
    // Check if users already exist in MongoDB
    const existingUsers = await mongoDb.collection('users').find({}).toArray();
    console.log(`📊 Found ${existingUsers.length} existing users in MongoDB`);
    
    // Only migrate users that don't already exist
    const usersToMigrate = users.filter(sqliteUser => 
      !existingUsers.some(mongoUser => mongoUser.username === sqliteUser.username)
    );
    
    if (usersToMigrate.length === 0) {
      console.log('ℹ️ All users already exist in MongoDB');
      return;
    }
    
    // Insert users into MongoDB
    const result = await mongoDb.collection('users').insertMany(usersToMigrate);
    console.log(`✅ Migrated ${result.insertedCount} users to MongoDB`);
    
  } catch (error) {
    console.error('❌ Error migrating users:', error);
  } finally {
    sqliteDb.close();
  }
}

// Migrate requests from SQLite to MongoDB (last 7 days)
async function migrateRequests() {
  if (!Database) {
    console.log('ℹ️ Skipping request migration - SQLite not available');
    return;
  }
  
  const sqliteDb = connectToSQLite();
  const mongoDb = await connectToMongo();
  
  try {
    console.log('🔄 Migrating requests (last 7 days)...');
    
    // Get requests from last 7 days
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const sevenDaysAgoISO = sevenDaysAgo.toISOString();
    
    const requests = sqliteDb.prepare(`
      SELECT * FROM requests 
      WHERE created_at >= ? 
      ORDER BY created_at DESC
    `).all(sevenDaysAgoISO);
    
    console.log(`📊 Found ${requests.length} requests from last 7 days in SQLite`);
    
    if (requests.length === 0) {
      console.log('ℹ️ No recent requests to migrate');
      return;
    }
    
    // Check if requests already exist in MongoDB
    const existingRequests = await mongoDb.collection('requests').find({}).toArray();
    console.log(`📊 Found ${existingRequests.length} existing requests in MongoDB`);
    
    // Only migrate requests that don't already exist
    const requestsToMigrate = requests.filter(sqliteRequest => 
      !existingRequests.some(mongoRequest => mongoRequest.id === sqliteRequest.id)
    );
    
    if (requestsToMigrate.length === 0) {
      console.log('ℹ️ All recent requests already exist in MongoDB');
      return;
    }
    
    // Insert requests into MongoDB
    const result = await mongoDb.collection('requests').insertMany(requestsToMigrate);
    console.log(`✅ Migrated ${result.insertedCount} requests to MongoDB`);
    
    // Migrate associated pickups
    await migratePickups(requestsToMigrate.map(r => r.id));
    
    // Migrate associated delivery attachments
    await migrateDeliveryAttachments(requestsToMigrate.map(r => r.id));
    
  } catch (error) {
    console.error('❌ Error migrating requests:', error);
  } finally {
    sqliteDb.close();
  }
}

// Migrate pickups for specific request IDs
async function migratePickups(requestIds) {
  if (!Database) {
    console.log('ℹ️ Skipping pickup migration - SQLite not available');
    return;
  }
  
  const sqliteDb = connectToSQLite();
  const mongoDb = await connectToMongo();
  
  try {
    if (requestIds.length === 0) return;
    
    console.log('🔄 Migrating pickups...');
    
    const placeholders = requestIds.map(() => '?').join(',');
    const pickups = sqliteDb.prepare(`
      SELECT * FROM pickups 
      WHERE request_id IN (${placeholders})
    `).all(...requestIds);
    
    console.log(`📊 Found ${pickups.length} pickups to migrate`);
    
    if (pickups.length === 0) {
      console.log('ℹ️ No pickups to migrate');
      return;
    }
    
    // Check if pickups already exist in MongoDB
    const existingPickups = await mongoDb.collection('pickups').find({}).toArray();
    
    // Only migrate pickups that don't already exist
    const pickupsToMigrate = pickups.filter(sqlitePickup => 
      !existingPickups.some(mongoPickup => mongoPickup.id === sqlitePickup.id)
    );
    
    if (pickupsToMigrate.length === 0) {
      console.log('ℹ️ All pickups already exist in MongoDB');
      return;
    }
    
    // Insert pickups into MongoDB
    const result = await mongoDb.collection('pickups').insertMany(pickupsToMigrate);
    console.log(`✅ Migrated ${result.insertedCount} pickups to MongoDB`);
    
  } catch (error) {
    console.error('❌ Error migrating pickups:', error);
  } finally {
    sqliteDb.close();
  }
}

// Migrate delivery attachments for specific request IDs
async function migrateDeliveryAttachments(requestIds) {
  if (!Database) {
    console.log('ℹ️ Skipping delivery attachment migration - SQLite not available');
    return;
  }
  
  const sqliteDb = connectToSQLite();
  const mongoDb = await connectToMongo();
  
  try {
    if (requestIds.length === 0) return;
    
    console.log('🔄 Migrating delivery attachments...');
    
    const placeholders = requestIds.map(() => '?').join(',');
    const attachments = sqliteDb.prepare(`
      SELECT * FROM delivery_attachments 
      WHERE request_id IN (${placeholders})
    `).all(...requestIds);
    
    console.log(`📊 Found ${attachments.length} delivery attachments to migrate`);
    
    if (attachments.length === 0) {
      console.log('ℹ️ No delivery attachments to migrate');
      return;
    }
    
    // Check if attachments already exist in MongoDB
    const existingAttachments = await mongoDb.collection('delivery_attachments').find({}).toArray();
    
    // Only migrate attachments that don't already exist
    const attachmentsToMigrate = attachments.filter(sqliteAttachment => 
      !existingAttachments.some(mongoAttachment => 
        mongoAttachment.request_id === sqliteAttachment.request_id && 
        mongoAttachment.attachment_path === sqliteAttachment.attachment_path
      )
    );
    
    if (attachmentsToMigrate.length === 0) {
      console.log('ℹ️ All delivery attachments already exist in MongoDB');
      return;
    }
    
    // Insert attachments into MongoDB
    const result = await mongoDb.collection('delivery_attachments').insertMany(attachmentsToMigrate);
    console.log(`✅ Migrated ${result.insertedCount} delivery attachments to MongoDB`);
    
  } catch (error) {
    console.error('❌ Error migrating delivery attachments:', error);
  } finally {
    sqliteDb.close();
  }
}

// Main migration function
async function runMigration() {
  try {
    console.log('🚀 Starting MongoDB migration...');
    
    await migrateUsers();
    await migrateRequests();
    
    console.log('✅ Migration completed successfully');
    
  } catch (error) {
    console.error('❌ Migration failed:', error);
  } finally {
    if (mongoClient) {
      await mongoClient.close();
    }
  }
}

// Run migration if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runMigration();
}

export { runMigration, migrateUsers, migrateRequests };
