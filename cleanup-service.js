import { getCollection } from './mongodb.js';
import { COLLECTIONS } from './mongodb-schema.js';
import { deleteFilesByRequestId, cleanupOldFiles } from './mongodb-storage.js';

// Auto-cleanup service for old requests and files
class CleanupService {
  
  // Clean up requests older than 7 days from completion
  static async cleanupOldRequests() {
    try {
      console.log('🧹 Starting cleanup of old requests...');
      
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
      
      // Find requests with delivery completed more than 7 days ago
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      
      const oldRequests = await requestsCollection.find({
        delivery_completed: true,
        delivery_completed_at: { $lt: sevenDaysAgo }
      }).toArray();
      
      console.log(`📊 Found ${oldRequests.length} old completed requests to cleanup`);
      
      let deletedRequests = 0;
      let deletedFiles = 0;
      
      for (const request of oldRequests) {
        try {
          // Delete associated files from GridFS (pickups, deliveries, general attachments)
          const filesDeleted = await deleteFilesByRequestId(request._id);
          deletedFiles += filesDeleted;
          
          // Delete delivery attachments from database
          const deliveryAttachmentDocs = await deliveryAttachmentsCollection.find({ request_id: request._id }).toArray();
          await deliveryAttachmentsCollection.deleteMany({ request_id: request._id });
          console.log(`🗑️ Deleted ${deliveryAttachmentDocs.length} delivery attachment records for request ${request._id}`);
          
          // Delete pickups from database
          const pickupDocs = await pickupsCollection.find({ request_id: request._id }).toArray();
          await pickupsCollection.deleteMany({ request_id: request._id });
          console.log(`🗑️ Deleted ${pickupDocs.length} pickup records for request ${request._id}`);
          
          // Delete the request
          await requestsCollection.deleteOne({ _id: request._id });
          
          deletedRequests++;
          console.log(`✅ Deleted old request: ${request._id} (completed on ${new Date(request.delivery_completed_at).toLocaleDateString()})`);
          
        } catch (error) {
          console.error(`❌ Error deleting request ${request._id}:`, error);
        }
      }
      
      console.log(`✅ Cleanup completed: ${deletedRequests} requests and ${deletedFiles} files deleted`);
      return { deletedRequests, deletedFiles };
      
    } catch (error) {
      console.error('❌ Error during request cleanup:', error);
      return { deletedRequests: 0, deletedFiles: 0 };
    }
  }
  
  // Clean up old files from GridFS
  static async cleanupOldFiles() {
    try {
      console.log('🧹 Starting cleanup of old files...');
      const deletedCount = await cleanupOldFiles();
      console.log(`✅ File cleanup completed: ${deletedCount} files deleted`);
      return deletedCount;
    } catch (error) {
      console.error('❌ Error during file cleanup:', error);
      return 0;
    }
  }
  
  // Delete request and all associated data
  static async deleteRequestAndAttachments(requestId) {
    try {
      console.log(`🗑️ Deleting request ${requestId} and all attachments...`);
      
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
      
      // Delete files from GridFS (pickups, deliveries, general attachments)
      const filesDeleted = await deleteFilesByRequestId(requestId);
      console.log(`🗑️ Deleted ${filesDeleted} files from GridFS for request ${requestId}`);
      
      // Delete delivery attachments from database
      const deliveryResult = await deliveryAttachmentsCollection.deleteMany({ request_id: requestId });
      console.log(`🗑️ Deleted ${deliveryResult.deletedCount} delivery attachment records`);
      
      // Delete pickups from database
      const pickupResult = await pickupsCollection.deleteMany({ request_id: requestId });
      console.log(`🗑️ Deleted ${pickupResult.deletedCount} pickup records`);
      
      // Delete the request
      const result = await requestsCollection.deleteOne({ _id: requestId });
      
      console.log(`✅ Request ${requestId} deleted with ${filesDeleted} files`);
      return { success: result.deletedCount > 0, filesDeleted };
      
    } catch (error) {
      console.error(`❌ Error deleting request ${requestId}:`, error);
      return { success: false, filesDeleted: 0 };
    }
  }
  
  // Run full cleanup (requests + files)
  static async runFullCleanup() {
    try {
      console.log('🧹 Starting full cleanup process...');
      
      const requestCleanup = await this.cleanupOldRequests();
      const fileCleanup = await this.cleanupOldFiles();
      
      console.log('✅ Full cleanup completed:', {
        deletedRequests: requestCleanup.deletedRequests,
        deletedFiles: requestCleanup.deletedFiles + fileCleanup
      });
      
      return {
        deletedRequests: requestCleanup.deletedRequests,
        deletedFiles: requestCleanup.deletedFiles + fileCleanup
      };
      
    } catch (error) {
      console.error('❌ Error during full cleanup:', error);
      return { deletedRequests: 0, deletedFiles: 0 };
    }
  }
  
  // Schedule automatic cleanup (run daily)
  static scheduleCleanup() {
    // Run cleanup every 24 hours
    const cleanupInterval = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
    
    setInterval(async () => {
      console.log('⏰ Running scheduled cleanup...');
      await this.runFullCleanup();
    }, cleanupInterval);
    
    console.log('⏰ Scheduled cleanup service started (runs every 24 hours)');
  }
}

export default CleanupService;
