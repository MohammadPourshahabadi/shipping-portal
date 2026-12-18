# 🚀 Development Workflow - EJ Walsh Shipping Portal

## Current Setup
- **Live Site**: https://yourdomain.com
- **Hosting**: DigitalOcean App Platform
- **Repository**: https://github.com/MohammadPourshahabadi/EJWalshShipping
- **Branch**: main (production)

## 📋 Making Changes & Deploying

### Step 1: Make Your Changes
1. **Edit files** in your local workspace
2. **Test locally** (optional but recommended):
   ```bash
   npm install
   node server.js
   ```
3. **Check your changes**:
   ```bash
   git status
   git diff
   ```

### Step 2: Commit & Push to GitHub
```bash
# Add your changes
git add .

# Commit with descriptive message
git commit -m "Description of your changes"

# Push to GitHub
git push origin main
```

### Step 3: Automatic Deployment
**DigitalOcean App Platform will automatically:**
- Detect the new commit on GitHub
- Build the application
- Deploy to production
- Update https://yourdomain.com

**Deployment typically takes 2-5 minutes.**

## 🔍 Monitoring Deployment

### Check Deployment Status
1. Go to [DigitalOcean Control Panel](https://cloud.digitalocean.com/)
2. Navigate to "Apps" → Your EJ Walsh Shipping app
3. Check the "Deployments" tab for status

### View Logs
- In DigitalOcean App Platform, go to "Runtime Logs"
- Monitor for any errors during deployment

### Test Live Site
- Visit https://yourdomain.com
- Test the functionality you modified
- Check browser console for any JavaScript errors

## 🛠️ Common Development Tasks

### Adding New Features
1. Make your code changes
2. Test locally if possible
3. Commit and push
4. Monitor deployment

### Updating Dependencies
```bash
# Update package.json if needed
npm install new-package

# Commit the changes
git add package.json package-lock.json
git commit -m "Add new dependency: package-name"
git push origin main
```

### Environment Variable Changes
1. Update variables in DigitalOcean App Platform:
   - Go to "Settings" → "App-Level Environment Variables"
   - Add/modify variables
   - Save changes
2. **Note**: Environment changes don't require code push

### Database Changes
- SQLite database is persistent on DigitalOcean
- Schema changes in `db.js` will auto-migrate on next deployment
- **Backup important data** before major schema changes

## 🚨 Troubleshooting

### Deployment Fails
1. Check DigitalOcean logs for error messages
2. Verify all dependencies in `package.json`
3. Check for syntax errors in your code
4. Ensure environment variables are set correctly

### Site Not Updating
1. Wait 5-10 minutes for DNS propagation
2. Clear browser cache (Ctrl+F5)
3. Check if deployment completed successfully
4. Verify the correct branch is being deployed

### Rollback if Needed
```bash
# Find the last working commit
git log --oneline

# Reset to previous commit (replace COMMIT_HASH)
git reset --hard COMMIT_HASH
git push origin main --force
```

## 📝 Best Practices

### Commit Messages
Use clear, descriptive commit messages:
- ✅ Good: "Add user profile picture upload feature"
- ✅ Good: "Fix route optimization bug for multiple pickups"
- ❌ Bad: "fix stuff"
- ❌ Bad: "update"

### Testing Before Push
1. **Syntax Check**: Ensure no JavaScript/Node.js syntax errors
2. **Dependencies**: Verify all required packages are in `package.json`
3. **Environment**: Check if new environment variables are needed
4. **Database**: Test any database schema changes locally

### Small, Frequent Commits
- Make small, focused changes
- Push frequently to avoid large, complex deployments
- Each commit should represent one logical change

## 🔐 Security Considerations

### Before Pushing
- **Never commit** `.env` files with real credentials
- **Never commit** database files with real data
- **Review** any new dependencies for security vulnerabilities
- **Test** authentication and authorization changes thoroughly

### After Deployment
- **Test** the live site functionality
- **Verify** security features still work
- **Check** that sensitive data isn't exposed
- **Monitor** logs for any security warnings

## 📞 Quick Commands Reference

```bash
# Check status
git status

# See what changed
git diff

# Add all changes
git add .

# Commit changes
git commit -m "Your message here"

# Push to GitHub (triggers deployment)
git push origin main

# View recent commits
git log --oneline -5

# Pull latest changes (if working with team)
git pull origin main
```

## 🎯 Next Steps

1. **Make your changes** to the codebase
2. **Test locally** (recommended)
3. **Commit and push** using the commands above
4. **Monitor deployment** in DigitalOcean
5. **Test live site** at https://yourdomain.com

Your changes will be live within 2-5 minutes of pushing to GitHub!
