#!/usr/bin/env node
import { getDefaultAdminPassword } from "./admin-password.js";

// FULL Database cleanup script - removes all data except admin user
// Usage: node cleanup-full.js
// WARNING: This will delete ALL users except admin!

import { connectToMongoDB } from './mongodb.js';
import { COLLECTIONS } from './mongodb-schema.js';
import { getCollection } from './mongodb.js';

async function cleanupDatabase() {
  try {
    console.log('🧹 Starting FULL database cleanup...');
    console.log('⚠️  WARNING: This will delete ALL users except admin!');
    console.log('✅ Use cleanup-requests-only.js if you want to keep all users');
    
    // Connect to MongoDB
    await connectToMongoDB();
    console.log('✅ Connected to MongoDB');
    
    // Get admin user first to preserve it
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    const adminUser = await usersCollection.findOne({ username: 'admin' });
    
    if (!adminUser) {
      console.log('❌ Admin user not found! Creating admin user...');
      // Create admin user if it doesn't exist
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
      console.log('✅ Admin user created');
    } else {
      console.log('✅ Admin user found and will be preserved');
    }
    
    // Clean up all collections except users
    console.log('🗑️ Cleaning up collections...');
    
    // 1. Clear requests collection
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const requestsResult = await requestsCollection.deleteMany({});
      console.log(`✅ Cleared ${requestsResult.deletedCount} requests`);
    } catch (error) {
      console.log('ℹ️ Requests collection not found or already empty');
    }
    
    // 2. Clear pickups collection
    try {
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      const pickupsResult = await pickupsCollection.deleteMany({});
      console.log(`✅ Cleared ${pickupsResult.deletedCount} pickups`);
    } catch (error) {
      console.log('ℹ️ Pickups collection not found or already empty');
    }
    
    // 3. Clear delivery_attachments collection
    try {
      const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
      const deliveryAttachmentsResult = await deliveryAttachmentsCollection.deleteMany({});
      console.log(`✅ Cleared ${deliveryAttachmentsResult.deletedCount} delivery attachments`);
    } catch (error) {
      console.log('ℹ️ Delivery attachments collection not found or already empty');
    }
    
    // 4. Clear file_metadata collection (if it exists)
    try {
      const fileMetadataCollection = await getCollection(COLLECTIONS.FILE_METADATA);
      const fileMetadataResult = await fileMetadataCollection.deleteMany({});
      console.log(`✅ Cleared ${fileMetadataResult.deletedCount} file metadata entries`);
    } catch (error) {
      console.log('ℹ️ File metadata collection not found or already empty');
    }
    
    // 5. Clear GridFS files (chunks and files collections)
    try {
      const { getDB } = await import('./mongodb.js');
      const db = await getDB();
      
      console.log('🗑️ Deleting GridFS files...');
      
      // Clear GridFS chunks
      const chunksCollection = db.collection('fs.chunks');
      const chunksResult = await chunksCollection.deleteMany({});
      console.log(`✅ Cleared ${chunksResult.deletedCount} GridFS chunks`);
      
      // Clear GridFS files
      const filesCollection = db.collection('fs.files');
      const filesResult = await filesCollection.deleteMany({});
      console.log(`✅ Cleared ${filesResult.deletedCount} GridFS files`);
      
      // Also clear the custom 'attachments' GridFS bucket used by the application
      const customChunksCollection = db.collection('attachments.chunks');
      const customFilesCollection = db.collection('attachments.files');
      
      try {
        const customChunksResult = await customChunksCollection.deleteMany({});
        console.log(`✅ Cleared ${customChunksResult.deletedCount} attachment chunks`);
      } catch (error) {
        console.log('ℹ️ Attachment chunks collection not found');
      }
      
      try {
        const customFilesResult = await customFilesCollection.deleteMany({});
        console.log(`✅ Cleared ${customFilesResult.deletedCount} attachment files`);
      } catch (error) {
        console.log('ℹ️ Attachment files collection not found');
      }
      
    } catch (error) {
      console.log('ℹ️ GridFS collections not found or already empty:', error.message);
    }
    
    // 6. Clear address tracking collections (if they exist)
    try {
      const pickupAddressesCollection = await getCollection('pickup_addresses');
      const pickupAddressesResult = await pickupAddressesCollection.deleteMany({});
      console.log(`✅ Cleared ${pickupAddressesResult.deletedCount} pickup address records`);
    } catch (error) {
      console.log('ℹ️ Pickup addresses collection not found (optional)');
    }
    
    try {
      const deliveryAddressesCollection = await getCollection('delivery_addresses');
      const deliveryAddressesResult = await deliveryAddressesCollection.deleteMany({});
      console.log(`✅ Cleared ${deliveryAddressesResult.deletedCount} delivery address records`);
    } catch (error) {
      console.log('ℹ️ Delivery addresses collection not found (optional)');
    }
    
    // 7. Clear all users except admin
    const usersResult = await usersCollection.deleteMany({ username: { $ne: 'admin' } });
    console.log(`✅ Cleared ${usersResult.deletedCount} non-admin users`);
    
    // Verify admin user still exists
    const remainingAdmin = await usersCollection.findOne({ username: 'admin' });
    if (remainingAdmin) {
      console.log('✅ Admin user preserved successfully');
      console.log(`   Username: ${remainingAdmin.username}`);
      console.log(`   Role: ${remainingAdmin.role}`);
      console.log(`   Created: ${remainingAdmin.created_at}`);
    } else {
      console.log('❌ ERROR: Admin user was deleted!');
    }
    
    // Show final statistics
    console.log('\n📊 Final Database Statistics:');
    const finalUsersCount = await usersCollection.countDocuments();
    
    // Get collection counts safely
    let finalRequestsCount = 0;
    let finalPickupsCount = 0;
    let finalDeliveryAttachmentsCount = 0;
    let finalFileMetadataCount = 0;
    let finalGridFSFilesCount = 0;
    
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      finalRequestsCount = await requestsCollection.countDocuments();
    } catch (error) { /* Collection doesn't exist */ }
    
    try {
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      finalPickupsCount = await pickupsCollection.countDocuments();
    } catch (error) { /* Collection doesn't exist */ }
    
    try {
      const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
      finalDeliveryAttachmentsCount = await deliveryAttachmentsCollection.countDocuments();
    } catch (error) { /* Collection doesn't exist */ }
    
    try {
      const fileMetadataCollection = await getCollection(COLLECTIONS.FILE_METADATA);
      finalFileMetadataCount = await fileMetadataCollection.countDocuments();
    } catch (error) { /* Collection doesn't exist */ }
    
    try {
      const { getDB } = await import('./mongodb.js');
      const db = await getDB();
      const filesCollection = db.collection('fs.files');
      const attachmentsFilesCollection = db.collection('attachments.files');
      const defaultGridFSFiles = await filesCollection.countDocuments();
      const attachmentGridFSFiles = await attachmentsFilesCollection.countDocuments();
      finalGridFSFilesCount = defaultGridFSFiles + attachmentGridFSFiles;
    } catch (error) { /* Collection doesn't exist */ }
    
    console.log(`   Users: ${finalUsersCount}`);
    console.log(`   Requests: ${finalRequestsCount}`);
    console.log(`   Pickups: ${finalPickupsCount}`);
    console.log(`   Delivery Attachments: ${finalDeliveryAttachmentsCount}`);
    console.log(`   File Metadata: ${finalFileMetadataCount}`);
    console.log(`   GridFS Files: ${finalGridFSFilesCount}`);
    
    console.log('\n🎉 Database cleanup completed successfully!');
    console.log('🔐 Admin username: admin (password set with ADMIN_PASSWORD)');
    
  } catch (error) {
    console.error('❌ Error during cleanup:', error);
    process.exit(1);
  } finally {
    process.exit(0);
  }
}

// Run the cleanup
cleanupDatabase();
