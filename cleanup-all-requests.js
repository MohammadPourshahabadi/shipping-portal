// Script to delete all requests and related data from MongoDB
import { connectToMongoDB, getCollection } from './mongodb.js';
import { COLLECTIONS } from './mongodb-schema.js';

async function cleanupAllRequests() {
  try {
    console.log('🧹 Starting complete database cleanup...');
    
    // Connect to MongoDB
    const { db } = await connectToMongoDB();
    const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
    const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
    const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
    
    // Get counts before deletion
    const requestCount = await requestsCollection.countDocuments();
    const pickupCount = await pickupsCollection.countDocuments();
    const attachmentCount = await deliveryAttachmentsCollection.countDocuments();
    
    console.log(`📊 Current database state:`);
    console.log(`  - Requests: ${requestCount}`);
    console.log(`  - Pickups: ${pickupCount}`);
    console.log(`  - Delivery Attachments: ${attachmentCount}`);
    
    if (requestCount === 0) {
      console.log('✅ Database is already clean - no requests to delete');
      return;
    }
    
    // Delete all delivery attachments
    console.log('\n🗑️ Deleting delivery attachments...');
    const deliveryResult = await deliveryAttachmentsCollection.deleteMany({});
    console.log(`✅ Deleted ${deliveryResult.deletedCount} delivery attachments`);
    
    // Delete all pickups
    console.log('\n🗑️ Deleting pickups...');
    const pickupResult = await pickupsCollection.deleteMany({});
    console.log(`✅ Deleted ${pickupResult.deletedCount} pickups`);
    
    // Delete all requests
    console.log('\n🗑️ Deleting requests...');
    const requestResult = await requestsCollection.deleteMany({});
    console.log(`✅ Deleted ${requestResult.deletedCount} requests`);
    
    // Verify cleanup
    const finalRequestCount = await requestsCollection.countDocuments();
    const finalPickupCount = await pickupsCollection.countDocuments();
    const finalAttachmentCount = await deliveryAttachmentsCollection.countDocuments();
    
    console.log('\n🎉 Database cleanup completed!');
    console.log(`📊 Final database state:`);
    console.log(`  - Requests: ${finalRequestCount}`);
    console.log(`  - Pickups: ${finalPickupCount}`);
    console.log(`  - Delivery Attachments: ${finalAttachmentCount}`);
    
    if (finalRequestCount === 0 && finalPickupCount === 0 && finalAttachmentCount === 0) {
      console.log('✅ Database is now completely clean!');
    } else {
      console.log('⚠️ Some data may still exist - check manually');
    }
    
  } catch (error) {
    console.error('❌ Error during cleanup:', error);
  }
}

cleanupAllRequests();
