# MongoDB Setup Guide for EJ Walsh Shipping

## Step 1: Create MongoDB Atlas Account

1. Go to https://www.mongodb.com/atlas
2. Click "Try Free" or "Start Free"
3. Sign up with your email or Google account

## Step 2: Create a Cluster

1. Choose "Shared" (free tier)
2. Select Cloud Provider (AWS, Google Cloud, or Azure)
3. Choose Region closest to your users
4. Cluster Name: "ejwalsh-shipping"
5. Click "Create Cluster"

## Step 3: Set Up Database Access

1. Go to "Database Access" in the left sidebar
2. Click "Add New Database User"
3. Authentication Method: Password
4. Username: "ejwalsh-admin"
5. Password: Generate a secure password (save it!)
6. Database User Privileges: "Read and write to any database"
7. Click "Add User"

## Step 4: Configure Network Access

1. Go to "Network Access" in the left sidebar
2. Click "Add IP Address"
3. Choose "Allow Access from Anywhere" (0.0.0.0/0) for development
4. Click "Confirm"

## Step 5: Get Connection String

1. Go to "Clusters" in the left sidebar
2. Click "Connect" on your cluster
3. Choose "Connect your application"
4. Driver: Node.js
5. Version: 4.1 or later
6. Copy the connection string

## Step 6: Configure Your Application

Create a `.env` file in your project root with:

```env
# MongoDB Configuration
MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
DB_NAME=ejwalsh_shipping

# Server Configuration
PORT=3000
NODE_ENV=development

# Session Secret
SESSION_SECRET=your_super_secure_session_secret_here

# Google Maps API Key
GOOGLE_MAPS_API_KEY=your_google_maps_api_key_here

# Security Settings
BCRYPT_ROUNDS=10
MAX_LOGIN_ATTEMPTS=5
LOCKOUT_TIME=900000
```

## Step 7: Replace Placeholders

Replace the following in your `.env` file:
- `<username>`: Your MongoDB username (e.g., ejwalsh-admin)
- `<password>`: Your MongoDB password
- `cluster0.xxxxx.mongodb.net`: Your actual cluster URL
- `your_super_secure_session_secret_here`: A random string for sessions
- `your_google_maps_api_key_here`: Your Google Maps API key

## Step 8: Test the Connection

1. Start your server: `node server.js`
2. Look for these messages:
   ```
   🗄️ Initializing MongoDB connection...
   ✅ Connected to MongoDB successfully
   📊 Using database: ejwalsh_shipping
   ✅ MongoDB collections initialized successfully
   👤 Default admin user created (username: admin, password: the value of ADMIN_PASSWORD)
   ✅ MongoDB initialized successfully
   ```

## Step 9: Verify Data

1. Go to MongoDB Atlas
2. Click "Browse Collections"
3. You should see your database with collections:
   - users
   - requests
   - pickups
   - delivery_attachments
   - pickup_addresses
   - delivery_addresses

## Troubleshooting

### Connection Issues
- Check your IP address is whitelisted
- Verify username and password are correct
- Ensure connection string is properly formatted

### Authentication Issues
- Make sure user has "Read and write to any database" privileges
- Check if password contains special characters that need encoding

### Network Issues
- Verify "Allow Access from Anywhere" is enabled
- Check if your firewall is blocking the connection

## Production Considerations

1. **Security**: Use specific IP addresses instead of 0.0.0.0/0
2. **Backup**: Enable automatic backups
3. **Monitoring**: Set up alerts for performance issues
4. **Scaling**: Consider upgrading to a paid plan for production

## Support

If you encounter issues:
1. Check MongoDB Atlas documentation
2. Verify your connection string format
3. Test with MongoDB Compass (desktop app)
4. Check server logs for specific error messages
