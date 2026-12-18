#!/usr/bin/env node
import { getDefaultAdminPassword } from "./admin-password.js";

// Web-based database cleanup script
// This can be called from the web interface or run directly

import { connectToMongoDB } from './mongodb.js';
import { COLLECTIONS } from './mongodb-schema.js';
import { getCollection } from './mongodb.js';

export async function performWebCleanup() {
  try {
    console.log('🧹 Starting web database cleanup...');
    
    // Connect to MongoDB
    await connectToMongoDB();
    
    // Get admin user first to preserve it
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    const adminUser = await usersCollection.findOne({ username: 'admin' });
    
    if (!adminUser) {
      console.log('❌ Admin user not found! Creating admin user...');
      const bcrypt = await import('bcrypt');
      const hashedPassword = await bcrypt.hash(getDefaultAdminPassword(), 10);
      
      const newAdmin = {
        username: 'admin',
        password_hash: hashedPassword,
        role: 'admin',
        accountDetails: {
          firstName: 'Admin',
          lastName: 'User',
          email: 'admin@example.com',
          phone: '',
          company: 'E J Walsh',
          address: '',
          city: '',
          postalCode: '',
          province: '',
          country: 'Canada'
        },
        created_at: new Date(),
        updated_at: new Date()
      };
      
      await usersCollection.insertOne(newAdmin);
    }
    
    // Clean up all collections
    const cleanupResults = {};
    
    // Clear requests
    const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
    cleanupResults.requests = await requestsCollection.deleteMany({});
    
    // Clear pickups
    const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
    cleanupResults.pickups = await pickupsCollection.deleteMany({});
    
    // Clear delivery attachments
    const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
    cleanupResults.deliveryAttachments = await deliveryAttachmentsCollection.deleteMany({});
    
    // Clear file metadata
    const fileMetadataCollection = await getCollection(COLLECTIONS.FILE_METADATA);
    cleanupResults.fileMetadata = await fileMetadataCollection.deleteMany({});
    
    // Clear GridFS files
    const db = await import('./mongodb.js').then(m => m.getDb());
    const chunksCollection = db.collection('fs.chunks');
    const filesCollection = db.collection('fs.files');
    
    cleanupResults.gridfsChunks = await chunksCollection.deleteMany({});
    cleanupResults.gridfsFiles = await filesCollection.deleteMany({});
    
    // Clear all users except admin
    cleanupResults.users = await usersCollection.deleteMany({ username: { $ne: 'admin' } });
    
    // Verify admin user still exists
    const remainingAdmin = await usersCollection.findOne({ username: 'admin' });
    
    return {
      success: true,
      message: 'Database cleaned successfully',
      adminPreserved: !!remainingAdmin,
      cleanupResults: {
        requests: cleanupResults.requests.deletedCount,
        pickups: cleanupResults.pickups.deletedCount,
        deliveryAttachments: cleanupResults.deliveryAttachments.deletedCount,
        fileMetadata: cleanupResults.fileMetadata.deletedCount,
        gridfsChunks: cleanupResults.gridfsChunks.deletedCount,
        gridfsFiles: cleanupResults.gridfsFiles.deletedCount,
        users: cleanupResults.users.deletedCount
      }
    };
    
  } catch (error) {
    console.error('❌ Error during web cleanup:', error);
    return {
      success: false,
      message: 'Cleanup failed: ' + error.message,
      error: error
    };
  }
}

// If run directly, execute the cleanup
if (import.meta.url === `file://${process.argv[1]}`) {
  performWebCleanup().then(result => {
    console.log('Cleanup result:', result);
    process.exit(result.success ? 0 : 1);
  });
}
