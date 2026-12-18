# Heroku Deployment Guide for EJ Walsh Shipping

## Prerequisites
- Heroku CLI installed
- Git repository with all changes committed
- MongoDB Atlas cluster set up

## Step 1: Set Environment Variables in Heroku

Run these commands to set up your environment variables in Heroku:

```bash
# MongoDB Configuration
heroku config:set MONGODB_URI="mongodb+srv://<username>:<password>@<your-cluster>.mongodb.net/?retryWrites=true&w=majority"
heroku config:set DB_NAME="ejwalsh_shipping"

# Server Configuration
heroku config:set NODE_ENV="production"
heroku config:set PORT="3000"

# Session Secret (generate a secure one)
heroku config:set SESSION_SECRET="your_super_secure_session_secret_for_production_2024"

# Google Maps API Key
heroku config:set GOOGLE_MAPS_API_KEY="your_google_maps_api_key_here"

# Security Settings
heroku config:set BCRYPT_ROUNDS="12"
heroku config:set MAX_LOGIN_ATTEMPTS="5"
heroku config:set LOCKOUT_TIME="900000"

# Production Security
heroku config:set ALLOWED_ORIGINS="https://your-heroku-app.herokuapp.com"
```

## Step 2: Deploy to Heroku

```bash
# Add Heroku remote (if not already added)
heroku git:remote -a your-heroku-app-name

# Deploy
git push heroku main
```

## Step 3: Verify Deployment

```bash
# Check logs
heroku logs --tail

# Open the app
heroku open
```

## Step 4: Set Up MongoDB Atlas Network Access

1. Go to MongoDB Atlas
2. Navigate to "Network Access"
3. Add Heroku's IP ranges or use 0.0.0.0/0 for development
4. Ensure your database user has proper permissions

## Troubleshooting

### Common Issues:

1. **Build Fails**: Check Node.js version in package.json
2. **MongoDB Connection Fails**: Verify network access and credentials
3. **App Crashes**: Check logs with `heroku logs --tail`
4. **Environment Variables**: Verify all required variables are set

### Useful Commands:

```bash
# View all config variables
heroku config

# View logs
heroku logs --tail

# Restart the app
heroku restart

# Scale the app
heroku ps:scale web=1

# Open a bash session
heroku run bash
```

## Production Checklist

- [ ] All environment variables set
- [ ] MongoDB Atlas network access configured
- [ ] SSL/HTTPS enabled (Heroku provides this automatically)
- [ ] Session secret is secure and unique
- [ ] Google Maps API key is valid
- [ ] App is running without errors
- [ ] Database connections are working
- [ ] File uploads are working with GridFS

## Security Notes

- Never commit `.env` files to Git
- Use strong, unique session secrets
- Regularly rotate API keys
- Monitor logs for suspicious activity
- Keep dependencies updated
