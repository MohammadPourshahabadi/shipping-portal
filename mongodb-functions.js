import { getCollection } from './mongodb.js';
import { COLLECTIONS } from './mongodb-schema.js';
import bcrypt from 'bcrypt';
import { ObjectId } from 'mongodb';

// MongoDB Database Functions
class MongoDBFunctions {
  
  // User Functions
  static async createUser(username, password, role, accountDetails = {}) {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      const hashedPassword = await bcrypt.hash(password, 10);
      
      const user = {
        username,
        password_hash: hashedPassword,
        role,
        accountDetails: {
          firstName: accountDetails.firstName || '',
          lastName: accountDetails.lastName || '',
          email: accountDetails.email || '',
          phone: accountDetails.phone || '',
          company: accountDetails.company || '',
          address: accountDetails.address || '',
          city: accountDetails.city || '',
          postalCode: accountDetails.postalCode || '',
          province: accountDetails.province || '',
          country: accountDetails.country || 'Canada',
          ...accountDetails
        },
        created_at: new Date(),
        updated_at: new Date()
      };
      
      const result = await usersCollection.insertOne(user);
      return { id: result.insertedId, ...user };
    } catch (error) {
      console.error('Error creating user:', error);
      throw error;
    }
  }
  
  static async updateUserAccountDetails(userId, accountDetails) {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      
      const updateData = {
        'accountDetails': {
          ...accountDetails,
          updated_at: new Date()
        },
        updated_at: new Date()
      };
      
      const result = await usersCollection.updateOne(
        { _id: userId },
        { $set: updateData }
      );
      
      return result.modifiedCount > 0;
    } catch (error) {
      console.error('Error updating user account details:', error);
      throw error;
    }
  }
  
  static async getUserAccountDetails(userId) {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      const user = await usersCollection.findOne(
        { _id: userId },
        { projection: { accountDetails: 1, username: 1, role: 1 } }
      );
      return user;
    } catch (error) {
      console.error('Error getting user account details:', error);
      throw error;
    }
  }
  
  static async getUserByUsername(username) {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      const user = await usersCollection.findOne({ username });
      if (user) {
        user.id = user._id; // Add id field for compatibility
        user.display_name = user.accountDetails?.firstName && user.accountDetails?.lastName 
          ? `${user.accountDetails.firstName} ${user.accountDetails.lastName}`.trim()
          : user.username; // Fallback to username if no display name
      }
      return user;
    } catch (error) {
      console.error('Error getting user by username:', error);
      throw error;
    }
  }
  
  static async getUserById(id) {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      // Convert string ID to ObjectId if needed
      const objectId = typeof id === 'string' ? new ObjectId(id) : id;
      const user = await usersCollection.findOne({ _id: objectId });
      if (user) {
        user.id = user._id; // Add id field for compatibility
        user.display_name = user.accountDetails?.firstName && user.accountDetails?.lastName 
          ? `${user.accountDetails.firstName} ${user.accountDetails.lastName}`.trim()
          : user.username; // Fallback to username if no display name
      }
      return user;
    } catch (error) {
      console.error('Error getting user by ID:', error);
      throw error;
    }
  }
  
  static async getAllUsers() {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      const users = await usersCollection.find({}, { 
        projection: { 
          _id: 1, 
          username: 1, 
          role: 1, 
          'accountDetails.firstName': 1, 
          'accountDetails.lastName': 1, 
          'accountDetails.email': 1,
          created_at: 1,
          updated_at: 1
        } 
      }).sort({ 'accountDetails.firstName': 1 }).toArray();
      
      // Transform to match expected format
      return users.map(user => ({
        id: user._id,
        username: user.username,
        display_name: `${user.accountDetails?.firstName || ''} ${user.accountDetails?.lastName || ''}`.trim() || user.username,
        email: user.accountDetails?.email || '',
        role: user.role,
        created_at: user.created_at,
        updated_at: user.updated_at
      }));
    } catch (error) {
      console.error('Error getting all users:', error);
      throw error;
    }
  }
  
  static async updateUser(userId, updateData) {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      
      // Convert string ID to ObjectId if needed
      const { ObjectId } = await import('mongodb');
      const objectId = typeof userId === 'string' ? new ObjectId(userId) : userId;
      
      const updateFields = {
        updated_at: new Date()
      };
      
      if (updateData.username) updateFields.username = updateData.username;
      if (updateData.role) updateFields.role = updateData.role;
      if (updateData.display_name) {
        // Split display_name into firstName and lastName
        const nameParts = updateData.display_name.split(' ');
        updateFields['accountDetails.firstName'] = nameParts[0] || '';
        updateFields['accountDetails.lastName'] = nameParts.slice(1).join(' ') || '';
      }
      if (updateData.email) {
        updateFields['accountDetails.email'] = updateData.email;
      }
      
      const result = await usersCollection.updateOne(
        { _id: objectId },
        { $set: updateFields }
      );
      
      return result.modifiedCount > 0;
    } catch (error) {
      console.error('Error updating user:', error);
      throw error;
    }
  }
  
  static async deleteUser(userId) {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      // Convert string ID to ObjectId if needed
      const { ObjectId } = await import('mongodb');
      const objectId = typeof userId === 'string' ? new ObjectId(userId) : userId;
      const result = await usersCollection.deleteOne({ _id: objectId });
      return result.deletedCount > 0;
    } catch (error) {
      console.error('Error deleting user:', error);
      throw error;
    }
  }
  
  static async updateUserPassword(userId, newPassword) {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      
      // Convert string ID to ObjectId if needed
      const { ObjectId } = await import('mongodb');
      const objectId = typeof userId === 'string' ? new ObjectId(userId) : userId;
      
      const result = await usersCollection.updateOne(
        { _id: objectId },
        { 
          $set: { 
            password_hash: hashedPassword,
            password_plain: newPassword, // Store plain text password for admin viewing
            updated_at: new Date()
          } 
        }
      );
      
      return result.modifiedCount > 0;
    } catch (error) {
      console.error('Error updating user password:', error);
      throw error;
    }
  }
  
  static async checkUsernameExists(username, excludeUserId = null) {
    try {
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      const query = { username };
      if (excludeUserId) {
        // Convert string ID to ObjectId if needed
        const { ObjectId } = await import('mongodb');
        const objectId = typeof excludeUserId === 'string' ? new ObjectId(excludeUserId) : excludeUserId;
        query._id = { $ne: objectId };
      }
      const user = await usersCollection.findOne(query);
      return !!user;
    } catch (error) {
      console.error('Error checking username exists:', error);
      throw error;
    }
  }
  
  static async getRequestsByUserId(userId) {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const requests = await requestsCollection.find({ user_id: userId }).toArray();
      return requests;
    } catch (error) {
      console.error('Error getting requests by user ID:', error);
      throw error;
    }
  }
  
  // Request Functions
  static async createRequest(requestData) {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      
      const request = {
        ...requestData,
        created_at: new Date(),
        updated_at: new Date()
      };
      
      const result = await requestsCollection.insertOne(request);
      return { id: result.insertedId, ...request };
    } catch (error) {
      console.error('Error creating request:', error);
      throw error;
    }
  }
  
  // SQLite-compatible insertRequest function
  static async insertRequest(userId, deliveryAddress, deliveryPostalCode, deliveryDate, deliveryTime, requestAttachmentPath, requestAttachmentName) {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      
      // Get the next sequential ID
      const lastRequest = await requestsCollection.findOne({}, { sort: { id: -1 } });
      const nextId = lastRequest ? String(parseInt(lastRequest.id) + 1).padStart(8, '0') : '00000001';
      
      console.log(`🔢 Creating new request with ID: ${nextId}`);
      
      const request = {
        id: nextId,
        user_id: userId,
        delivery_address: deliveryAddress,
        delivery_postal_code: deliveryPostalCode,
        delivery_date: deliveryDate,
        delivery_time: deliveryTime,
        request_attachment_path: requestAttachmentPath,
        request_attachment_name: requestAttachmentName,
        status: 'ACTIVE',
        created_at: new Date(),
        updated_at: new Date()
      };
      
      const result = await requestsCollection.insertOne(request);
      console.log(`✅ Created request ${nextId} with _id: ${result.insertedId}`);
      return { id: nextId, _id: result.insertedId, ...request };
    } catch (error) {
      console.error('Error inserting request:', error);
      throw error;
    }
  }
  
  // SQLite-compatible insertPickup function
  static async insertPickup(requestId, pickupAddress, pickupPostalCode, pickupCloseTime, note, poNumber, deliveryName, pickupName, attachmentPath, attachmentName) {
    try {
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      
      console.log(`🔢 Creating pickup for request ID: ${requestId} (type: ${typeof requestId})`);
      
      const pickup = {
        request_id: requestId, // Use simple string ID directly
        pickup_address: pickupAddress,
        pickup_postal_code: pickupPostalCode,
        pickup_close_time: pickupCloseTime,
        note: note,
        po_number: poNumber,
        delivery_name: deliveryName,
        pickup_name: pickupName,
        attachment_path: attachmentPath,
        attachment_name: attachmentName,
        fileId: attachmentPath, // Add fileId field for compatibility with template
        name: attachmentName, // Add name field for compatibility with template
        completed: false,
        created_at: new Date(),
        updated_at: new Date()
      };
      const result = await pickupsCollection.insertOne(pickup);
      console.log(`✅ Created pickup with _id: ${result.insertedId} for request ${requestId}`);
      return result.insertedId.toString(); // Return as string to match SQLite behavior
    } catch (error) {
      console.error('Error inserting pickup:', error);
      throw error;
    }
  }
  
  static async getActiveRequests() {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      const requests = await requestsCollection.find({ status: 'ACTIVE' }).toArray();
      
      // Add user information to each request
      const requestsWithUsers = await Promise.all(requests.map(async (request) => {
        const user = await usersCollection.findOne({ _id: request.user_id });
        const user_name = user ? (user.accountDetails?.firstName && user.accountDetails?.lastName
          ? `${user.accountDetails.firstName} ${user.accountDetails.lastName}`.trim()
          : user.username) : 'Unknown User';
        
        return { 
          ...request, 
          id: request.id || request._id.toString(), // Use string id if available, fallback to _id
          user_name 
        };
      }));
      
      return requestsWithUsers;
    } catch (error) {
      console.error('Error getting active requests:', error);
      throw error;
    }
  }
  
  static async getAllRequests() {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      const requests = await requestsCollection.find({}).sort({ created_at: -1 }).toArray();
      
      // Add user information to each request
      const requestsWithUsers = await Promise.all(requests.map(async (request) => {
        const user = await usersCollection.findOne({ _id: request.user_id });
        const user_name = user ? (user.accountDetails?.firstName && user.accountDetails?.lastName
          ? `${user.accountDetails.firstName} ${user.accountDetails.lastName}`.trim()
          : user.username) : 'Unknown User';
        
        return { 
          ...request, 
          id: request.id || request._id.toString(), // Use string id if available, fallback to _id
          user_name 
        };
      }));
      
      return requestsWithUsers;
    } catch (error) {
      console.error('Error getting all requests:', error);
      throw error;
    }
  }
  
  static async getRequestById(id) {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      
      console.log(`🔍 getRequestById called with ID: ${id} (type: ${typeof id})`);
      
      // Try to find by simple string ID first (new format)
      let request = await requestsCollection.findOne({ id: id });
      console.log(`📋 Found by simple ID:`, request ? 'YES' : 'NO');
      
      // If not found by simple ID, try ObjectId (legacy format)
      if (!request) {
        try {
          const { ObjectId } = await import('mongodb');
          const objectId = new ObjectId(id);
          request = await requestsCollection.findOne({ _id: objectId });
          console.log(`📋 Found by ObjectId:`, request ? 'YES' : 'NO');
        } catch (error) {
          console.log(`❌ ObjectId conversion failed:`, error.message);
        }
      }
      
      // If still not found, try by _id as string
      if (!request) {
        request = await requestsCollection.findOne({ _id: id });
        console.log(`📋 Found by _id string:`, request ? 'YES' : 'NO');
      }
      
      if (request) {
        // Ensure the request has both id and _id fields
        const result = { 
          ...request, 
          id: request.id || request._id.toString(),
          _id: request._id 
        };
        console.log(`📋 Returning request:`, { id: result.id, _id: result._id, status: result.status });
        return result;
      }
      
      console.log(`❌ Request not found with ID: ${id}`);
      return null;
    } catch (error) {
      console.error('Error getting request by ID:', error);
      throw error;
    }
  }
  
  static async cancelRequest(requestId) {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      
      console.log(`🔍 MongoDB cancelRequest called with ID: ${requestId} (type: ${typeof requestId})`);
      
      // Try different approaches to find the request
      let requestObjectId = null;
      let request = null;
      
      // First, try to find by simple string ID (new format)
      request = await requestsCollection.findOne({ id: requestId });
      console.log(`📋 Found by simple ID:`, request ? 'YES' : 'NO');
      if (request) {
        requestObjectId = request._id;
      }
      
      // If not found by simple ID, try ObjectId (legacy format)
      if (!request) {
        try {
          const { ObjectId } = await import('mongodb');
          requestObjectId = new ObjectId(requestId);
          request = await requestsCollection.findOne({ _id: requestObjectId });
          console.log(`📋 Found by ObjectId:`, request ? 'YES' : 'NO');
        } catch (error) {
          console.log(`❌ ObjectId conversion failed:`, error.message);
        }
      }
      
      // If still not found, try by _id as string
      if (!request) {
        request = await requestsCollection.findOne({ _id: requestId });
        console.log(`📋 Found by _id string:`, request ? 'YES' : 'NO');
        if (request) {
          requestObjectId = request._id;
        }
      }
      
      if (!request) {
        console.log(`❌ Request not found with ID: ${requestId}`);
        return false;
      }
      
      const result = await requestsCollection.updateOne(
        { _id: requestObjectId },
        { 
          $set: { 
            status: 'CANCELED',
            updated_at: new Date()
          }
        }
      );
      return result.modifiedCount > 0;
    } catch (error) {
      console.error('Error canceling request:', error);
      throw error;
    }
  }

  static async cancelRequestAny(requestId) {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      
      console.log(`🔍 MongoDB cancelRequestAny called with ID: ${requestId} (type: ${typeof requestId})`);
      
      // Try different approaches to find the request
      let requestObjectId = null;
      let request = null;
      
      // First, try to find by simple string ID (new format)
      request = await requestsCollection.findOne({ id: requestId });
      console.log(`📋 Found by simple ID:`, request ? 'YES' : 'NO');
      if (request) {
        requestObjectId = request._id;
      }
      
      // If not found by simple ID, try ObjectId (legacy format)
      if (!request) {
        try {
          const { ObjectId } = await import('mongodb');
          requestObjectId = new ObjectId(requestId);
          request = await requestsCollection.findOne({ _id: requestObjectId });
          console.log(`📋 Found by ObjectId:`, request ? 'YES' : 'NO');
        } catch (error) {
          console.log(`❌ ObjectId conversion failed:`, error.message);
        }
      }
      
      // If still not found, try by _id as string
      if (!request) {
        request = await requestsCollection.findOne({ _id: requestId });
        console.log(`📋 Found by _id string:`, request ? 'YES' : 'NO');
        if (request) {
          requestObjectId = request._id;
        }
      }
      
      if (!request) {
        console.log(`❌ Request not found with ID: ${requestId}`);
        return false;
      }
      
      const result = await requestsCollection.updateOne(
        { _id: requestObjectId },
        { 
          $set: { 
            status: 'CANCELED',
            updated_at: new Date()
          }
        }
      );
      return result.modifiedCount > 0;
    } catch (error) {
      console.error('Error canceling request:', error);
      throw error;
    }
  }
  
  static async deleteRequest(requestId) {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
      
      console.log(`🔍 MongoDB deleteRequest called with ID: ${requestId} (type: ${typeof requestId})`);
      
      // Try different approaches to find the request
      let requestObjectId = null;
      let request = null;
      
      // First, try to find by simple string ID (new format)
      request = await requestsCollection.findOne({ id: requestId });
      console.log(`📋 Found by simple ID:`, request ? 'YES' : 'NO');
      if (request) {
        requestObjectId = request._id;
      }
      
      // If not found by simple ID, try ObjectId (legacy format)
      if (!request) {
        try {
          const { ObjectId } = await import('mongodb');
          requestObjectId = new ObjectId(requestId);
          request = await requestsCollection.findOne({ _id: requestObjectId });
          console.log(`📋 Found by ObjectId:`, request ? 'YES' : 'NO');
        } catch (error) {
          console.log(`❌ ObjectId conversion failed:`, error.message);
        }
      }
      
      // If still not found, try by _id as string
      if (!request) {
        request = await requestsCollection.findOne({ _id: requestId });
        console.log(`📋 Found by _id string:`, request ? 'YES' : 'NO');
        if (request) {
          requestObjectId = request._id;
        }
      }
      
      if (!request) {
        console.log(`❌ Request not found with ID: ${requestId}`);
        return false;
      }
      
      console.log(`📋 Request found for deletion:`, { id: request.id, _id: request._id, status: request.status });
      
      // Get all pickup attachments before deleting (try both ID formats)
      let pickups = await pickupsCollection.find({ request_id: requestId }).toArray();
      if (pickups.length === 0) {
        pickups = await pickupsCollection.find({ request_id: requestObjectId }).toArray();
      }
      const pickupAttachmentIds = pickups
        .filter(p => p.attachment_path)
        .map(p => p.attachment_path);
      
      // Get all delivery attachments before deleting (try both ID formats)
      let deliveryAttachments = await deliveryAttachmentsCollection.find({ request_id: requestId }).toArray();
      if (deliveryAttachments.length === 0) {
        deliveryAttachments = await deliveryAttachmentsCollection.find({ request_id: requestObjectId }).toArray();
      }
      const deliveryAttachmentIds = deliveryAttachments
        .filter(da => da.attachment_path)
        .map(da => da.attachment_path);
      
      // Delete related data from collections (try both ID formats)
      let pickupDeleteResult = await pickupsCollection.deleteMany({ request_id: requestId });
      if (pickupDeleteResult.deletedCount === 0) {
        pickupDeleteResult = await pickupsCollection.deleteMany({ request_id: requestObjectId });
      }
      
      let deliveryDeleteResult = await deliveryAttachmentsCollection.deleteMany({ request_id: requestId });
      if (deliveryDeleteResult.deletedCount === 0) {
        deliveryDeleteResult = await deliveryAttachmentsCollection.deleteMany({ request_id: requestObjectId });
      }
      
      // Delete the request
      const result = await requestsCollection.deleteOne({ _id: requestObjectId });
      
      // Delete GridFS attachments if any exist
      if (result.deletedCount > 0) {
        const { deleteFileFromGridFS, deleteFilesByRequestId } = await import('./mongodb-storage.js');
        
        // Delete pickup attachments from GridFS
        for (const attachmentId of pickupAttachmentIds) {
          await deleteFileFromGridFS(attachmentId);
        }
        
        // Delete delivery attachments from GridFS
        for (const attachmentId of deliveryAttachmentIds) {
          await deleteFileFromGridFS(attachmentId);
        }
        
        // Also delete any files associated with the request ID in metadata
        const deletedFilesCount = await deleteFilesByRequestId(requestObjectId);
        
        console.log(`🗑️ Deleted request ${requestId} with ${pickupAttachmentIds.length + deliveryAttachmentIds.length + deletedFilesCount} attachments from GridFS`);
      }
      
      return result.deletedCount > 0;
    } catch (error) {
      console.error('Error deleting request:', error);
      throw error;
    }
  }
  
  // Pickup Functions
  static async createPickup(pickupData) {
    try {
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      
      const pickup = {
        ...pickupData,
        created_at: new Date()
      };
      
      const result = await pickupsCollection.insertOne(pickup);
      return { id: result.insertedId, ...pickup };
    } catch (error) {
      console.error('Error creating pickup:', error);
      throw error;
    }
  }
  
  static async getPickupsByRequestId(requestId) {
    try {
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      
      console.log(`🔍 getPickupsByRequestId called with ID: ${requestId} (type: ${typeof requestId})`);
      
      // Try to find by simple string ID first (new format)
      let pickups = await pickupsCollection.find({ request_id: requestId }).toArray();
      console.log(`📋 Found by simple ID: ${pickups.length} pickups`);
      
      // If not found by simple ID, try ObjectId (legacy format)
      if (pickups.length === 0) {
        try {
          const { ObjectId } = await import('mongodb');
          const requestObjectId = new ObjectId(requestId);
          pickups = await pickupsCollection.find({ request_id: requestObjectId }).toArray();
          console.log(`📋 Found by ObjectId: ${pickups.length} pickups`);
        } catch (error) {
          console.log(`❌ ObjectId conversion failed:`, error.message);
        }
      }
      
      // Ensure both 'address' and 'pickup_address' fields exist for compatibility
      const result = pickups.map(pickup => ({ 
        ...pickup, 
        id: pickup._id,
        address: pickup.pickup_address || pickup.address,
        pickup_address: pickup.pickup_address || pickup.address
      }));
      
      console.log(`DEBUG: getPickupsByRequestId for ${requestId}:`, result.map(p => ({ 
        id: p.id, 
        address: p.pickup_address, 
        attachment_path: p.attachment_path, 
        attachment_name: p.attachment_name,
        fileId: p.fileId,
        name: p.name
      })));
      
      return result;
    } catch (error) {
      console.error('Error getting pickups by request ID:', error);
      throw error;
    }
  }
  
  static async markPickupComplete(pickupId, attachmentPath, attachmentName) {
    try {
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      const result = await pickupsCollection.updateOne(
        { _id: new ObjectId(pickupId) },
        { 
          $set: { 
            completed: true,
            attachment_path: attachmentPath,
            attachment_name: attachmentName,
            updated_at: new Date()
          }
        }
      );
      return result.modifiedCount > 0;
    } catch (error) {
      console.error('Error marking pickup complete:', error);
      throw error;
    }
  }

  // GridFS file operations
  static async getFileMetadata(fileId) {
    try {
      const { getBucket } = await import('./mongodb-storage.js');
      const bucket = await getBucket();
      const files = await bucket.find({ _id: new ObjectId(fileId) }).toArray();
      return files[0] || null;
    } catch (error) {
      console.error('Error getting file metadata:', error);
      throw error;
    }
  }

  static async getFileFromGridFS(fileId) {
    try {
      const { getBucket } = await import('./mongodb-storage.js');
      const bucket = await getBucket();
      const downloadStream = bucket.openDownloadStream(new ObjectId(fileId));
      
      return new Promise((resolve, reject) => {
        const chunks = [];
        downloadStream.on('data', (chunk) => {
          chunks.push(chunk);
        });
        downloadStream.on('end', () => {
          resolve(Buffer.concat(chunks));
        });
        downloadStream.on('error', (error) => {
          reject(error);
        });
      });
    } catch (error) {
      console.error('Error getting file from GridFS:', error);
      throw error;
    }
  }
  
  // Delivery Functions
  static async markDeliveryComplete(requestId, attachmentPaths, attachmentNames) {
    try {
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
      
      // Find the request first to get the correct _id
      let requestObjectId = null;
      let request = await requestsCollection.findOne({ id: requestId });
      if (request) {
        requestObjectId = request._id;
      } else {
        // Try ObjectId format
        try {
          const { ObjectId } = await import('mongodb');
          requestObjectId = new ObjectId(requestId);
          request = await requestsCollection.findOne({ _id: requestObjectId });
        } catch (error) {
          console.log(`❌ ObjectId conversion failed:`, error.message);
        }
      }
      
      if (!request || !requestObjectId) {
        console.log(`❌ Request not found with ID: ${requestId}`);
        return false;
      }
      
      // Update request status using the correct _id
      await requestsCollection.updateOne(
        { _id: requestObjectId },
        { 
          $set: { 
            delivery_completed: 1,
            status: 'COMPLETED',
            updated_at: new Date()
          }
        }
      );
      
      // Insert delivery attachments
      if (attachmentPaths && attachmentNames) {
        const attachments = attachmentPaths.map((path, index) => ({
          request_id: request.id || requestId, // Use string id from request or fallback to requestId
          attachment_path: path,
          attachment_name: attachmentNames[index],
          uploaded_at: new Date()
        }));
        
        if (attachments.length > 0) {
          await deliveryAttachmentsCollection.insertMany(attachments);
        }
      }
      
      return true;
    } catch (error) {
      console.error('Error marking delivery complete:', error);
      throw error;
    }
  }
  
  static async getDeliveryAttachments(requestId) {
    try {
      const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
      
      // Try to find by simple string ID first (new format)
      let attachments = await deliveryAttachmentsCollection.find({ request_id: requestId }).toArray();
      
      // If not found by simple ID, try ObjectId (legacy format)
      if (attachments.length === 0) {
        try {
          const { ObjectId } = await import('mongodb');
          const objectId = new ObjectId(requestId);
          attachments = await deliveryAttachmentsCollection.find({ request_id: objectId }).toArray();
        } catch (error) {
          console.log(`❌ ObjectId conversion failed:`, error.message);
        }
      }
      
      return attachments.map(attachment => ({ ...attachment, id: attachment._id }));
    } catch (error) {
      console.error('Error getting delivery attachments:', error);
      throw error;
    }
  }
  
  // Address Functions
  static async createPickupAddress(addressData) {
    try {
      const pickupAddressesCollection = await getCollection(COLLECTIONS.PICKUP_ADDRESSES);
      
      const address = {
        ...addressData,
        created_at: new Date()
      };
      
      const result = await pickupAddressesCollection.insertOne(address);
      return { id: result.insertedId, ...address };
    } catch (error) {
      console.error('Error creating pickup address:', error);
      throw error;
    }
  }
  
  static async createDeliveryAddress(addressData) {
    try {
      const deliveryAddressesCollection = await getCollection(COLLECTIONS.DELIVERY_ADDRESSES);
      
      const address = {
        ...addressData,
        created_at: new Date()
      };
      
      const result = await deliveryAddressesCollection.insertOne(address);
      return { id: result.insertedId, ...address };
    } catch (error) {
      console.error('Error creating delivery address:', error);
      throw error;
    }
  }
  
  static async getPickupAddressesByUserId(userId) {
    try {
      const pickupAddressesCollection = await getCollection(COLLECTIONS.PICKUP_ADDRESSES);
      return await pickupAddressesCollection.find({ user_id: userId }).toArray();
    } catch (error) {
      console.error('Error getting pickup addresses by user ID:', error);
      throw error;
    }
  }
  
  static async getDeliveryAddressesByUserId(userId) {
    try {
      const deliveryAddressesCollection = await getCollection(COLLECTIONS.DELIVERY_ADDRESSES);
      return await deliveryAddressesCollection.find({ user_id: userId }).toArray();
    } catch (error) {
      console.error('Error getting delivery addresses by user ID:', error);
      throw error;
    }
  }
  
  // Address Tracking Functions (for frequent addresses)
  static async trackPickupAddress(address, name, postalCode, nickname) {
    try {
      const pickupAddressesCollection = await getCollection(COLLECTIONS.PICKUP_ADDRESSES);
      
      // Try to find existing address
      const existing = await pickupAddressesCollection.findOne({ address: address });
      
      if (existing) {
        // Update existing address
        await pickupAddressesCollection.updateOne(
          { address: address },
          { 
            $set: { 
              name: name || existing.name,
              postal_code: postalCode || existing.postal_code,
              nickname: nickname || existing.nickname,
              last_used: new Date()
            },
            $inc: { usage_count: 1 }
          }
        );
      } else {
        // Insert new address
        await pickupAddressesCollection.insertOne({
          address: address,
          name: name || null,
          postal_code: postalCode || null,
          nickname: nickname || null,
          usage_count: 1,
          last_used: new Date(),
          created_at: new Date()
        });
      }
    } catch (error) {
      console.error('Error tracking pickup address:', error);
      // Don't throw - this is a non-critical operation
    }
  }
  
  static async trackDeliveryAddress(address, name, postalCode, nickname) {
    try {
      const deliveryAddressesCollection = await getCollection(COLLECTIONS.DELIVERY_ADDRESSES);
      
      // Try to find existing address
      const existing = await deliveryAddressesCollection.findOne({ address: address });
      
      if (existing) {
        // Update existing address
        await deliveryAddressesCollection.updateOne(
          { address: address },
          { 
            $set: { 
              name: name || existing.name,
              postal_code: postalCode || existing.postal_code,
              nickname: nickname || existing.nickname,
              last_used: new Date()
            },
            $inc: { usage_count: 1 }
          }
        );
      } else {
        // Insert new address
        await deliveryAddressesCollection.insertOne({
          address: address,
          name: name || null,
          postal_code: postalCode || null,
          nickname: nickname || null,
          usage_count: 1,
          last_used: new Date(),
          created_at: new Date()
        });
      }
    } catch (error) {
      console.error('Error tracking delivery address:', error);
      // Don't throw - this is a non-critical operation
    }
  }
  
  static async getFrequentPickupAddresses(limit = 10) {
    try {
      const pickupAddressesCollection = await getCollection(COLLECTIONS.PICKUP_ADDRESSES);
      const addresses = await pickupAddressesCollection
        .find({})
        .sort({ usage_count: -1, last_used: -1 })
        .limit(limit)
        .toArray();
      return addresses.map(addr => ({ ...addr, id: addr._id }));
    } catch (error) {
      console.error('Error getting frequent pickup addresses:', error);
      throw error;
    }
  }
  
  static async getFrequentDeliveryAddresses(limit = 10) {
    try {
      const deliveryAddressesCollection = await getCollection(COLLECTIONS.DELIVERY_ADDRESSES);
      const addresses = await deliveryAddressesCollection
        .find({})
        .sort({ usage_count: -1, last_used: -1 })
        .limit(limit)
        .toArray();
      return addresses.map(addr => ({ ...addr, id: addr._id }));
    } catch (error) {
      console.error('Error getting frequent delivery addresses:', error);
      throw error;
    }
  }
}

export default MongoDBFunctions;
