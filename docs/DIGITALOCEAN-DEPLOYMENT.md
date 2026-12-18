# 🌊 DigitalOcean Deployment Guide - yourdomain.com

## Step 1: Push Code to GitHub

First, make sure your code is on GitHub:

```bash
git add .
git commit -m "Prepare for production deployment"
git push origin main
```

## Step 2: DigitalOcean App Platform Setup

### 2.1: Create New App
1. Go to [DigitalOcean Cloud Control Panel](https://cloud.digitalocean.com/)
2. Click "Apps" in the left sidebar
3. Click "Create App"
4. Choose "GitHub" as source
5. Select your `EJWalshShipping` repository
6. Choose `main` branch
7. Auto-deploy: ON (recommended)

### 2.2: Configure Build Settings
- **Build Command**: `npm install`
- **Run Command**: `node server.js`
- **Environment**: Node.js
- **HTTP Port**: 3000

### 2.3: Set Environment Variables
In the App Platform, go to "Settings" > "App-Level Environment Variables" and add:

```bash
NODE_ENV=production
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
```

## Step 3: Domain Configuration

### 3.1: Add Custom Domain
1. In your App settings, go to "Domains"
2. Click "Add Domain"
3. Enter: `yourdomain.com`
4. Also add: `www.yourdomain.com`
5. DigitalOcean will provide DNS records

### 3.2: Update DNS Records
In your domain registrar (where you bought yourdomain.com):

**Add these DNS records:**
```
Type: CNAME
Name: @
Value: [provided by DigitalOcean]

Type: CNAME  
Name: www
Value: [provided by DigitalOcean]
```

## Step 4: Deploy

1. Click "Create Resources"
2. Wait for deployment (5-10 minutes)
3. DigitalOcean will automatically:
   - Build your app
   - Deploy to servers
   - Configure SSL certificates
   - Set up domain routing

## Step 5: Post-Deployment Setup

### 5.1: Test Your Site
1. Visit `https://yourdomain.com`
2. Login with: `admin` / the password you set in `ADMIN_PASSWORD`
3. Test all features:
   - Create new request
   - View all requests
   - User management
   - Route optimization

### 5.2: Security Updates
1. Change admin password immediately
2. Update SESSION_SECRET to a unique value
3. Test email functionality
4. Verify Google Maps integration

## Step 6: Monitoring & Maintenance

### 6.1: App Platform Features
- **Logs**: View real-time application logs
- **Metrics**: Monitor CPU, memory, requests
- **Alerts**: Set up notifications
- **Scaling**: Auto-scale based on traffic

### 6.2: Database Considerations
- SQLite works for small-medium traffic
- For high traffic, consider DigitalOcean Managed Database
- Regular backups via DigitalOcean Spaces

## Troubleshooting

### Common Issues:
1. **Build Fails**: Check Node.js version in package.json
2. **Environment Variables**: Verify all are set correctly
3. **Domain Not Working**: Check DNS propagation (24-48 hours)
4. **SSL Issues**: DigitalOcean handles this automatically

### Debug Commands:
```bash
# View logs
doctl apps logs <app-id>

# Check app status
doctl apps get <app-id>
```

## Cost Estimate

**DigitalOcean App Platform:**
- Basic: $5-12/month
- Professional: $25-50/month
- Includes SSL, domain, scaling

**Total Monthly Cost: ~$5-25** (depending on traffic)

## Support

- DigitalOcean Documentation: docs.digitalocean.com
- Community: community.digitalocean.com
- Support tickets: Available with paid plans
