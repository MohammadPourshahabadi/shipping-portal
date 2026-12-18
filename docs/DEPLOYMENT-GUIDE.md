# 🚀 EJ Walsh Shipping Portal - Deployment Guide

## Step 1: Choose Your Hosting Platform

### Recommended: Railway (Easiest)
1. Go to [railway.app](https://railway.app)
2. Sign up with GitHub
3. Connect your repository

### Alternative: Render
1. Go to [render.com](https://render.com)
2. Sign up with GitHub
3. Create new Web Service

### Alternative: Heroku
1. Go to [heroku.com](https://heroku.com)
2. Create account
3. Install Heroku CLI

## Step 2: Environment Variables Setup

Set these environment variables in your hosting platform:

```bash
NODE_ENV=production
PORT=3000
SESSION_SECRET=your_super_secure_random_string_here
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
```

## Step 3: Database Setup

The app uses SQLite which will work on most hosting platforms. The database file will be created automatically.

## Step 4: Deploy

### For Railway:
1. Push code to GitHub
2. Import project in Railway
3. Set environment variables
4. Deploy automatically

### For Render:
1. Connect GitHub repo
2. Set build command: `npm install`
3. Set start command: `node server.js`
4. Set environment variables
5. Deploy

### For Heroku:
```bash
heroku create your-app-name
heroku config:set NODE_ENV=production
heroku config:set SESSION_SECRET=your-secret
# ... set all other env vars
git push heroku main
```

## Step 5: Post-Deployment

1. Visit your deployed URL
2. Login with admin and the password you set in ADMIN_PASSWORD
3. Test all functionality
4. Update passwords
5. Configure custom domain (optional)

## Security Notes

- Change SESSION_SECRET to a secure random string
- Update admin password after deployment
- Consider using a managed database for production
- Set up SSL certificates (most platforms do this automatically)

## Troubleshooting

- Check logs for errors
- Ensure all environment variables are set
- Verify database permissions
- Test email configuration
