import "dotenv/config";
import { MongoClient } from 'mongodb';

// MongoDB connection configuration
const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.DB_NAME || 'ejwalsh_shipping';

console.log('DEBUG: MongoDB configuration loaded');
console.log('DEBUG: MONGODB_URI available:', !!MONGODB_URI);
console.log('DEBUG: DB_NAME:', DB_NAME);

let client;
let db;

// Connect to MongoDB
async function connectToMongoDB() {
  try {
    if (!client) {
      console.log('🔗 Connecting to MongoDB...');
      client = new MongoClient(MONGODB_URI);
      await client.connect();
      console.log('✅ Connected to MongoDB successfully');
    }
    
    if (!db) {
      db = client.db(DB_NAME);
      console.log(`📊 Using database: ${DB_NAME}`);
    }
    
    return { client, db };
  } catch (error) {
    console.error('❌ MongoDB connection error:', error);
    throw error;
  }
}

// Get database instance
async function getDB() {
  if (!db) {
    await connectToMongoDB();
  }
  return db;
}

// Get collection
async function getCollection(collectionName) {
  const database = await getDB();
  return database.collection(collectionName);
}

// Close connection
async function closeConnection() {
  if (client) {
    await client.close();
    console.log('🔌 MongoDB connection closed');
  }
}

// Test connection
async function testConnection() {
  try {
    const { db } = await connectToMongoDB();
    await db.admin().ping();
    console.log('✅ MongoDB connection test successful');
    return true;
  } catch (error) {
    console.error('❌ MongoDB connection test failed:', error);
    return false;
  }
}

export {
  connectToMongoDB,
  getDB,
  getCollection,
  closeConnection,
  testConnection,
  MONGODB_URI,
  DB_NAME
};
