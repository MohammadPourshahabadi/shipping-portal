#!/bin/bash
# EJ Walsh Shipping - Quick Deploy Script

echo "🚀 EJ Walsh Shipping - Quick Deploy Script"
echo "=========================================="

echo ""
echo "📋 Current status:"
git status

echo ""
read -p "📝 Enter your commit message: " commit_msg

echo ""
echo "🔄 Adding changes..."
git add .

echo ""
echo "💾 Committing changes..."
git commit -m "$commit_msg"

echo ""
echo "🚀 Pushing to GitHub (this will trigger deployment)..."
git push origin main

echo ""
echo "✅ Deployment initiated!"
echo "🌐 Your changes will be live at https://yourdomain.com in 2-5 minutes"
echo ""
echo "📊 To monitor deployment:"
echo "   - Go to: https://cloud.digitalocean.com/"
echo "   - Navigate to Apps → Your EJ Walsh Shipping app"
echo "   - Check the 'Deployments' tab"
echo ""
