#!/bin/bash
# EJ Walsh Shipping - Step 2: Clone and Setup App
echo "📦 Cloning EJ Walsh Shipping Portal..."

# Create app directory
mkdir -p /var/www/ejwalsh-shipping
cd /var/www/ejwalsh-shipping

# Clone repository
git clone https://github.com/MohammadPourshahabadi/EJWalshShipping.git .

# Install dependencies
npm install

echo "✅ Step 2 Complete: App cloned and dependencies installed"
echo "📝 Next: Create .env file with deploy-step3.sh"
