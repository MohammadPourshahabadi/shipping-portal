import { getDefaultAdminPassword } from "./admin-password.js";
import { getCollection } from './mongodb.js';

// MongoDB Collections and Schema
const COLLECTIONS = {
  USERS: 'users',
  REQUESTS: 'requests',
  PICKUPS: 'pickups',
  DELIVERY_ATTACHMENTS: 'delivery_attachments',
  PICKUP_ADDRESSES: 'pickup_addresses',
  DELIVERY_ADDRESSES: 'delivery_addresses'
};

// User Schema
const userSchema = {
  id: 'INTEGER PRIMARY KEY AUTOINCREMENT',
  username: 'TEXT UNIQUE NOT NULL',
  password: 'TEXT NOT NULL',
  role: 'TEXT NOT NULL CHECK(role IN ("admin", "manager", "creator", "driver"))',
  created_at: 'DATETIME DEFAULT CURRENT_TIMESTAMP'
};

// Request Schema
const requestSchema = {
  id: 'INTEGER PRIMARY KEY AUTOINCREMENT',
  creator_id: 'INTEGER NOT NULL',
  delivery_address: 'TEXT NOT NULL',
  delivery_date: 'DATE NOT NULL',
  delivery_time: 'TIME NOT NULL',
  delivery_contact_name: 'TEXT',
  delivery_contact_phone: 'TEXT',
  status: 'TEXT DEFAULT "ACTIVE" CHECK(status IN ("ACTIVE", "COMPLETED", "CANCELED"))',
  delivery_completed: 'INTEGER DEFAULT 0',
  created_at: 'DATETIME DEFAULT CURRENT_TIMESTAMP',
  updated_at: 'DATETIME DEFAULT CURRENT_TIMESTAMP'
};

// Pickup Schema
const pickupSchema = {
  id: 'INTEGER PRIMARY KEY AUTOINCREMENT',
  request_id: 'INTEGER NOT NULL',
  pickup_address: 'TEXT NOT NULL',
  pickup_date: 'DATE NOT NULL',
  pickup_time: 'TIME NOT NULL',
  pickup_close_time: 'TIME',
  pickup_contact_name: 'TEXT',
  pickup_contact_phone: 'TEXT',
  completed: 'INTEGER DEFAULT 0',
  attachment_path: 'TEXT',
  attachment_name: 'TEXT',
  created_at: 'DATETIME DEFAULT CURRENT_TIMESTAMP'
};

// Delivery Attachment Schema
const deliveryAttachmentSchema = {
  id: 'INTEGER PRIMARY KEY AUTOINCREMENT',
  request_id: 'INTEGER NOT NULL',
  attachment_path: 'TEXT NOT NULL',
  attachment_name: 'TEXT NOT NULL',
  uploaded_at: 'DATETIME DEFAULT CURRENT_TIMESTAMP'
};

// Pickup Address Schema
const pickupAddressSchema = {
  id: 'INTEGER PRIMARY KEY AUTOINCREMENT',
  user_id: 'INTEGER NOT NULL',
  nickname: 'TEXT NOT NULL',
  street_number: 'TEXT NOT NULL',
  street_name: 'TEXT NOT NULL',
  unit: 'TEXT',
  city: 'TEXT NOT NULL',
  postal_code: 'TEXT NOT NULL',
  is_pinned: 'INTEGER DEFAULT 0',
  created_at: 'DATETIME DEFAULT CURRENT_TIMESTAMP'
};

// Delivery Address Schema
const deliveryAddressSchema = {
  id: 'INTEGER PRIMARY KEY AUTOINCREMENT',
  user_id: 'INTEGER NOT NULL',
  nickname: 'TEXT NOT NULL',
  street_number: 'TEXT NOT NULL',
  street_name: 'TEXT NOT NULL',
  unit: 'TEXT',
  city: 'TEXT NOT NULL',
  postal_code: 'TEXT NOT NULL',
  is_pinned: 'INTEGER DEFAULT 0',
  created_at: 'DATETIME DEFAULT CURRENT_TIMESTAMP'
};

// Initialize MongoDB Collections
async function initializeCollections() {
  try {
    console.log('🔧 Initializing MongoDB collections...');
    
    // Create collections if they don't exist
    const collections = Object.values(COLLECTIONS);
    
    for (const collectionName of collections) {
      const collection = await getCollection(collectionName);
      
      // Create indexes for better performance
      switch (collectionName) {
        case COLLECTIONS.USERS:
          await collection.createIndex({ username: 1 }, { unique: true });
          break;
        case COLLECTIONS.REQUESTS:
          await collection.createIndex({ creator_id: 1 });
          await collection.createIndex({ status: 1 });
          await collection.createIndex({ delivery_date: 1 });
          break;
        case COLLECTIONS.PICKUPS:
          await collection.createIndex({ request_id: 1 });
          await collection.createIndex({ completed: 1 });
          break;
        case COLLECTIONS.DELIVERY_ATTACHMENTS:
          await collection.createIndex({ request_id: 1 });
          break;
        case COLLECTIONS.PICKUP_ADDRESSES:
          await collection.createIndex({ user_id: 1 });
          await collection.createIndex({ is_pinned: 1 });
          break;
        case COLLECTIONS.DELIVERY_ADDRESSES:
          await collection.createIndex({ user_id: 1 });
          await collection.createIndex({ is_pinned: 1 });
          break;
      }
    }
    
    console.log('✅ MongoDB collections initialized successfully');
    return true;
  } catch (error) {
    console.error('❌ Error initializing MongoDB collections:', error);
    return false;
  }
}

// Create default admin user
async function createDefaultAdmin() {
  try {
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    
    // Check if admin user already exists
    const existingAdmin = await usersCollection.findOne({ username: 'admin' });
    if (existingAdmin) {
      console.log('👤 Admin user already exists');
      
      // Fix existing admin user if it has wrong field names
      if (existingAdmin.password && !existingAdmin.password_hash) {
        console.log('🔧 Fixing existing admin user field names...');
        const bcrypt = await import('bcrypt');
        const hashedPassword = await bcrypt.hash(getDefaultAdminPassword(), 10);
        
        await usersCollection.updateOne(
          { username: 'admin' },
          {
            $set: {
              password_hash: hashedPassword,
              id: existingAdmin._id.toString()
            },
            $unset: { password: "" }
          }
        );
        console.log('✅ Admin user field names fixed');
      }
      return;
    }
    
    // Create default admin user
    const bcrypt = await import('bcrypt');
    const hashedPassword = await bcrypt.hash(getDefaultAdminPassword(), 10);
    
    const adminUser = {
      username: 'admin',
      password_hash: hashedPassword,
      role: 'admin',
      created_at: new Date()
    };
    
    await usersCollection.insertOne(adminUser);
    console.log('👤 Default admin user created (username: admin)');
  } catch (error) {
    console.error('❌ Error creating default admin user:', error);
  }
}

export {
  COLLECTIONS,
  initializeCollections,
  createDefaultAdmin,
  userSchema,
  requestSchema,
  pickupSchema,
  deliveryAttachmentSchema,
  pickupAddressSchema,
  deliveryAddressSchema
};
