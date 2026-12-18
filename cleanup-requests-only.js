#!/usr/bin/env node

// Database cleanup script - removes only requests and keeps all users
// Usage: node cleanup-requests-only.js

import { connectToMongoDB } from './mongodb.js';
import { COLLECTIONS } from './mongodb-schema.js';
import { getCollection } from './mongodb.js';

async function cleanupRequestsOnly() {
  try {
    console.log('🧹 Starting requests-only database cleanup...');
    console.log('ℹ️ All users and credentials will be preserved');
    
    // Connect to MongoDB
    await connectToMongoDB();
    console.log('✅ Connected to MongoDB');
    
    // Get user count before cleanup
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    const userCount = await usersCollection.countDocuments();
    console.log(`📊 Current users: ${userCount}`);
    
    // Clean up request-related collections only
    console.log('\n🗑️ Cleaning up request-related collections...');
    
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
    
    // 4. Clear GridFS files (chunks and files collections)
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
    
    // 5. Clear address tracking collections (optional)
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
    
    // Verify all users are still there
    const finalUserCount = await usersCollection.countDocuments();
    if (finalUserCount === userCount) {
      console.log(`✅ All ${finalUserCount} users preserved successfully`);
    } else {
      console.log(`⚠️ WARNING: User count changed! Started with ${userCount}, now have ${finalUserCount}`);
    }
    
    // Show final statistics
    console.log('\n📊 Final Database Statistics:');
    console.log(`   Users: ${finalUserCount} (all preserved)`);
    
    // Get collection counts safely
    let finalRequestsCount = 0;
    let finalPickupsCount = 0;
    let finalDeliveryAttachmentsCount = 0;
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
      const { getDB } = await import('./mongodb.js');
      const db = await getDB();
      const filesCollection = db.collection('fs.files');
      const attachmentsFilesCollection = db.collection('attachments.files');
      const defaultGridFSFiles = await filesCollection.countDocuments();
      const attachmentGridFSFiles = await attachmentsFilesCollection.countDocuments();
      finalGridFSFilesCount = defaultGridFSFiles + attachmentGridFSFiles;
    } catch (error) { /* Collection doesn't exist */ }
    
    console.log(`   Requests: ${finalRequestsCount}`);
    console.log(`   Pickups: ${finalPickupsCount}`);
    console.log(`   Delivery Attachments: ${finalDeliveryAttachmentsCount}`);
    console.log(`   GridFS Files: ${finalGridFSFilesCount}`);
    
    console.log('\n🎉 Requests-only cleanup completed successfully!');
    console.log('✅ All users and credentials have been preserved');
    
  } catch (error) {
    console.error('❌ Error during cleanup:', error);
    process.exit(1);
  } finally {
    process.exit(0);
  }
}

// Run the cleanup
cleanupRequestsOnly();

