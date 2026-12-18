#!/bin/bash
# EJ Walsh Shipping - Step 5: Start Production Server
echo "🚀 Starting EJ Walsh Shipping Portal in production..."

cd /var/www/ejwalsh-shipping

# Create uploads directory
mkdir -p uploads

# Start with PM2
pm2 start server.js --name "ejwalsh-shipping"
pm2 startup
pm2 save

# Show status
pm2 status

echo "✅ Step 5 Complete: App is running!"
echo "🌐 Your app should be accessible at http://165.227.40.123"
echo "📝 Next: Set up SSL with deploy-ssl.sh"
