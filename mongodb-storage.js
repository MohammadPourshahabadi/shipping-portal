import "dotenv/config";
import { MongoClient, GridFSBucket } from 'mongodb';
import multer from 'multer';

// MongoDB connection configuration
const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.DB_NAME || 'ejwalsh_shipping';

let client;
let db;
let bucket;

// Connect to MongoDB
async function connectToMongoDB() {
  try {
    if (!client) {
      console.log('🔗 Connecting to MongoDB for file storage...');
      client = new MongoClient(MONGODB_URI);
      await client.connect();
      console.log('✅ Connected to MongoDB for file storage');
    }
    
    if (!db) {
      db = client.db(DB_NAME);
      console.log(`📊 Using database for file storage: ${DB_NAME}`);
    }
    
    if (!bucket) {
      bucket = new GridFSBucket(db, { bucketName: 'attachments' });
      console.log('📁 GridFS bucket initialized for attachments');
    }
    
    return { client, db, bucket };
  } catch (error) {
    console.error('❌ MongoDB file storage connection error:', error);
    throw error;
  }
}

// Custom storage engine for GridFS
class GridFSStorage {
  constructor(options = {}) {
    this.options = options;
  }

  async _handleFile(req, file, cb) {
    console.log('DEBUG: GridFS _handleFile called with file:', {
      fieldname: file.fieldname,
      originalname: file.originalname,
      mimetype: file.mimetype,
      size: file.size
    });
    
    try {
      // Generate unique filename
      const timestamp = Date.now();
      const randomString = Math.random().toString(36).substring(2, 15);
      const filename = `${timestamp}_${randomString}_${file.originalname}`;
      
      // Determine attachment type based on fieldname
      let attachmentType = 'general';
      if (file.fieldname.includes('pickup_attachment')) {
        attachmentType = 'pickup';
      } else if (file.fieldname.includes('delivery_attachment')) {
        attachmentType = 'delivery';
      } else if (file.fieldname.includes('request_attachment')) {
        attachmentType = 'request';
      }
      
      // Determine folder based on attachment type
      let folder = 'general';
      if (attachmentType === 'pickup') {
        folder = 'pickups';
      } else if (attachmentType === 'delivery') {
        folder = 'deliveries';
      } else if (attachmentType === 'request') {
        folder = 'requests';
      }
      
      // Create organized filename with folder structure
      const organizedFilename = `${folder}/${filename}`;
      
      // Get GridFS bucket
      const { bucket } = await connectToMongoDB();
      
      // Create upload stream
      const uploadStream = bucket.openUploadStream(organizedFilename, {
        metadata: {
          originalName: file.originalname,
          uploadDate: new Date(),
          requestId: req.body.requestId || req.params.id,
          attachmentType: attachmentType,
          userId: req.session?.userId,
          folder: folder
        }
      });
      
      console.log('DEBUG: GridFS upload stream created for:', organizedFilename);
      
      // Pipe file stream directly to GridFS upload stream
      file.stream.pipe(uploadStream);
      
      uploadStream.on('finish', () => {
        console.log('DEBUG: GridFS file saved successfully:', {
          fileId: uploadStream.id,
          filename: organizedFilename,
          size: uploadStream.length
        });
        
        cb(null, {
          fileId: uploadStream.id,
          filename: organizedFilename,
          originalName: file.originalname,
          size: uploadStream.length,
          attachmentType: attachmentType,
          folder: folder
        });
      });
      
      uploadStream.on('error', (error) => {
        console.error('DEBUG: GridFS upload error:', error);
        cb(error);
      });
      
      file.stream.on('error', (error) => {
        console.error('DEBUG: File stream error:', error);
        cb(error);
      });
      
    } catch (error) {
      console.error('DEBUG: GridFS _handleFile error:', error);
      cb(error);
    }
  }

  _removeFile(req, file, cb) {
    // Cleanup if needed
    cb(null);
  }
}

// Multer configuration for GridFS
const storage = new GridFSStorage();

// File upload middleware
const upload = multer({
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    console.log('DEBUG: Multer fileFilter called with file:', {
      fieldname: file.fieldname,
      originalname: file.originalname,
      mimetype: file.mimetype
    });
    
    // Allow images and documents
    const allowedTypes = /jpeg|jpg|png|gif|pdf|doc|docx|txt/;
    const extname = allowedTypes.test(file.originalname.toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    console.log('DEBUG: File filter check:', {
      extname,
      mimetype,
      allowed: mimetype && extname
    });
    
    if (mimetype && extname) {
      console.log('DEBUG: File accepted by filter');
      return cb(null, true);
    } else {
      console.log('DEBUG: File rejected by filter');
      cb(new Error('Only images and documents are allowed'));
    }
  }
});

// Get database instance
async function getDB() {
  if (!db) {
    await connectToMongoDB();
  }
  return db;
}

// Get GridFS bucket
async function getBucket() {
  if (!bucket) {
    await connectToMongoDB();
  }
  return bucket;
}

// Save file to GridFS with organized folder structure
async function saveFileToGridFS(file, metadata = {}) {
  try {
    console.log('DEBUG: saveFileToGridFS called with:', { 
      filename: file.filename, 
      originalname: file.originalname, 
      size: file.size,
      hasBuffer: !!file.buffer,
      metadata: metadata 
    });
    
    const { bucket } = await connectToMongoDB();
    
    // Use the filename from our custom storage or generate one
    const filename = file.gridfsFilename || file.filename || file.originalname;
    const fileMetadata = file.gridfsMetadata || metadata;
    
    // Determine folder based on attachment type
    let folder = 'general';
    if (fileMetadata.attachmentType === 'pickup') {
      folder = 'pickups';
    } else if (fileMetadata.attachmentType === 'delivery') {
      folder = 'deliveries';
    } else if (fileMetadata.attachmentType === 'request') {
      folder = 'requests';
    }
    
    // Create organized filename with folder structure
    const organizedFilename = `${folder}/${filename}`;
    
    console.log('DEBUG: About to create upload stream for:', organizedFilename);
    
    const uploadStream = bucket.openUploadStream(organizedFilename, {
      metadata: {
        ...fileMetadata,
        folder: folder,
        uploadDate: new Date()
      }
    });
    
    console.log('DEBUG: Upload stream created, writing buffer...');
    
    // Write file buffer to GridFS
    uploadStream.write(file.buffer);
    uploadStream.end();
    
    return new Promise((resolve, reject) => {
      uploadStream.on('finish', () => {
        resolve({
          fileId: uploadStream.id,
          filename: organizedFilename,
          originalName: file.originalname,
          folder: folder
        });
      });
      
      uploadStream.on('error', reject);
    });
  } catch (error) {
    console.error('Error saving file to GridFS:', error);
    throw error;
  }
}

// Get file from GridFS
async function getFileFromGridFS(fileId) {
  try {
    const { bucket } = await connectToMongoDB();
    const downloadStream = bucket.openDownloadStream(fileId);
    
    return new Promise((resolve, reject) => {
      const chunks = [];
      
      downloadStream.on('data', (chunk) => {
        chunks.push(chunk);
      });
      
      downloadStream.on('end', () => {
        const buffer = Buffer.concat(chunks);
        resolve(buffer);
      });
      
      downloadStream.on('error', reject);
    });
  } catch (error) {
    console.error('Error getting file from GridFS:', error);
    throw error;
  }
}

// Delete file from GridFS
async function deleteFileFromGridFS(fileId) {
  try {
    const { bucket } = await connectToMongoDB();
    await bucket.delete(fileId);
    console.log(`🗑️ Deleted file ${fileId} from GridFS`);
    return true;
  } catch (error) {
    console.error('Error deleting file from GridFS:', error);
    return false;
  }
}

// Get file metadata from GridFS
async function getFileMetadata(fileId) {
  try {
    const { bucket } = await connectToMongoDB();
    const files = await bucket.find({ _id: fileId }).toArray();
    return files[0] || null;
  } catch (error) {
    console.error('Error getting file metadata:', error);
    return null;
  }
}

// List files by request ID
async function getFilesByRequestId(requestId) {
  try {
    const { bucket } = await connectToMongoDB();
    const files = await bucket.find({ 
      'metadata.requestId': requestId 
    }).toArray();
    return files;
  } catch (error) {
    console.error('Error getting files by request ID:', error);
    return [];
  }
}

// Delete all files for a request
async function deleteFilesByRequestId(requestId) {
  try {
    const { bucket } = await connectToMongoDB();
    const files = await getFilesByRequestId(requestId);
    
    for (const file of files) {
      await bucket.delete(file._id);
      console.log(`🗑️ Deleted file ${file.filename} for request ${requestId}`);
    }
    
    return files.length;
  } catch (error) {
    console.error('Error deleting files by request ID:', error);
    return 0;
  }
}

// Auto-cleanup old files (7 days after completion)
async function cleanupOldFiles() {
  try {
    const { bucket } = await connectToMongoDB();
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    
    const oldFiles = await bucket.find({
      'metadata.uploadDate': { $lt: sevenDaysAgo }
    }).toArray();
    
    let deletedCount = 0;
    for (const file of oldFiles) {
      await bucket.delete(file._id);
      deletedCount++;
      console.log(`🗑️ Auto-deleted old file: ${file.filename}`);
    }
    
    console.log(`🧹 Cleanup completed: ${deletedCount} old files deleted`);
    return deletedCount;
  } catch (error) {
    console.error('Error during file cleanup:', error);
    return 0;
  }
}

// Close connection
async function closeConnection() {
  if (client) {
    await client.close();
    console.log('🔌 MongoDB file storage connection closed');
  }
}

export {
  connectToMongoDB,
  getDB,
  getBucket,
  upload,
  saveFileToGridFS,
  getFileFromGridFS,
  deleteFileFromGridFS,
  getFileMetadata,
  getFilesByRequestId,
  deleteFilesByRequestId,
  cleanupOldFiles,
  closeConnection
};
