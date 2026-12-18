// Script to update MongoDB request IDs to simple sequential numbers
import { connectToMongoDB, getCollection } from './mongodb.js';
import { COLLECTIONS } from './mongodb-schema.js';

async function updateRequestIds() {
  try {
    console.log('🔄 Updating request IDs to simple sequential numbers...');
    
    // Connect to MongoDB
    const { db } = await connectToMongoDB();
    const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
    const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
    const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
    
    // Get all requests
    const requests = await requestsCollection.find({}).toArray();
    console.log(`📊 Found ${requests.length} requests to update`);
    
    if (requests.length === 0) {
      console.log('❌ No requests found to update');
      return;
    }
    
    // Create a mapping of old ObjectId to new simple ID
    const idMapping = new Map();
    let counter = 1;
    
    for (const request of requests) {
      const newId = String(counter).padStart(8, '0'); // 00000001, 00000002, etc.
      idMapping.set(request._id.toString(), newId);
      counter++;
    }
    
    console.log('📋 ID Mapping:');
    for (const [oldId, newId] of idMapping) {
      console.log(`  ${oldId} -> ${newId}`);
    }
    
    // Update requests with new IDs
    console.log('\n🔄 Updating requests...');
    for (const request of requests) {
      const newId = idMapping.get(request._id.toString());
      
      // Update the request with new ID
      await requestsCollection.updateOne(
        { _id: request._id },
        { 
          $set: { 
            id: newId,
            updated_at: new Date()
          } 
        }
      );
      
      console.log(`✅ Updated request ${request._id} -> ${newId}`);
    }
    
    // Update pickups with new request IDs
    console.log('\n🔄 Updating pickups...');
    for (const [oldId, newId] of idMapping) {
      const result = await pickupsCollection.updateMany(
        { request_id: oldId },
        { 
          $set: { 
            request_id: newId,
            updated_at: new Date()
          } 
        }
      );
      
      if (result.modifiedCount > 0) {
        console.log(`✅ Updated ${result.modifiedCount} pickups for request ${oldId} -> ${newId}`);
      }
    }
    
    // Update delivery attachments with new request IDs
    console.log('\n🔄 Updating delivery attachments...');
    for (const [oldId, newId] of idMapping) {
      const result = await deliveryAttachmentsCollection.updateMany(
        { request_id: oldId },
        { 
          $set: { 
            request_id: newId,
            updated_at: new Date()
          } 
        }
      );
      
      if (result.modifiedCount > 0) {
        console.log(`✅ Updated ${result.modifiedCount} delivery attachments for request ${oldId} -> ${newId}`);
      }
    }
    
    console.log('\n🎉 Successfully updated all request IDs!');
    console.log('📊 Summary:');
    console.log(`  - ${requests.length} requests updated`);
    console.log(`  - Request IDs now use format: 00000001, 00000002, etc.`);
    console.log('\n💡 You can now test delete/cancel with simple IDs!');
    
  } catch (error) {
    console.error('❌ Error updating request IDs:', error);
  }
}

updateRequestIds();
