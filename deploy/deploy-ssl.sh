#!/bin/bash
# EJ Walsh Shipping - SSL Setup
echo "🔒 Setting up SSL certificate for yourdomain.com..."

# Install Certbot
apt install -y certbot python3-certbot-nginx

# Get SSL certificate (make sure DNS is pointing to this server first!)
certbot --nginx -d yourdomain.com -d www.yourdomain.com --non-interactive --agree-tos --email you@example.com

# Set up auto-renewal
systemctl enable certbot.timer

echo "✅ SSL Complete: Your site should be accessible at https://yourdomain.com"
echo "🎉 Deployment finished!"
