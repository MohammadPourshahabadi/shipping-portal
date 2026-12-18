#!/bin/bash
# EJ Walsh Shipping - Step 1: System Setup
echo "🚀 Setting up DigitalOcean Droplet for EJ Walsh Shipping..."

# Update system
apt update && apt upgrade -y

# Install Node.js 18
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
apt-get install -y nodejs

# Install PM2 and other tools
npm install -g pm2
apt install -y nginx git nano

echo "✅ Step 1 Complete: System setup finished"
echo "📁 Next: Run deploy-step2.sh"
