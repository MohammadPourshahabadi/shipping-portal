#!/bin/bash
# EJ Walsh Shipping - Step 3: Environment Configuration
echo "⚙️ Creating production environment file..."

cd /var/www/ejwalsh-shipping

cat > .env << 'EOF'
NODE_ENV=production
PORT=3000
SESSION_SECRET=generate_a_long_random_string
DB_PATH=./shipping.db
SMTP_HOST=smtp-mail.outlook.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=you@example.com
SMTP_PASS=your_email_app_password
DRIVER_EMAIL=you@example.com
ADMIN_EMAIL=you@example.com
APP_EMAIL=you@example.com
GOOGLE_MAPS_API_KEY=your_google_maps_api_key_here
BCRYPT_ROUNDS=12
MAX_LOGIN_ATTEMPTS=5
LOCKOUT_TIME=900000
BASE_URL=https://yourdomain.com
EOF

echo "✅ Step 3 Complete: Environment file created"
echo "🌐 Next: Configure Nginx with deploy-step4.sh"
