// server.js
import "dotenv/config";
import express from "express";
import session from "express-session";
import path from "path";
import dotenv from "dotenv";
import multer from "multer";
// nodemailer removed - no longer sending emails
import { fileURLToPath } from "url";
import bcrypt from "bcrypt";
import { Client } from "@googlemaps/google-maps-services-js";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { body, validationResult } from "express-validator";
import cors from "cors";
import compression from "compression";
import https from "https";
import http from "http";
import fs from "fs";

import {
  db,
  initDb,
  getUserByUsername as sqliteGetUserByUsername,
  getUserById as sqliteGetUserById,
  insertRequest as sqliteInsertRequest,
  insertPickup as sqliteInsertPickup,
  trackPickupAddress,
  getFrequentPickupAddresses,
  trackDeliveryAddress,
  getFrequentDeliveryAddresses,
  getAllRequests,
  getActiveRequests,
  cancelRequest,
  cancelRequestAny,
  getRequestWithPickups,
  getRequestWithPickupsAny,
  markPickupComplete,
  markDeliveryComplete,
  getDeliveryAttachments,
  getCompletedRequests,
  deleteRequest,
  deleteOldCompletedRequests,
  getOldCompletedRequests,
  deleteRequestAndAttachments,
} from "./db.js";

// MongoDB imports
import { ObjectId } from "mongodb";
import { connectToMongoDB, testConnection, MONGODB_URI } from "./mongodb.js";
import { initializeCollections, createDefaultAdmin } from "./mongodb-schema.js";
import MongoDBFunctions from "./mongodb-functions.js";
import { upload, getFileFromGridFS, deleteFilesByRequestId, saveFileToGridFS, getFileMetadata } from "./mongodb-storage.js";
import CleanupService from "./cleanup-service.js";
import { runMigration } from "./mongodb-migration.js";
import { getDefaultAdminPassword, hasConfiguredAdminPassword } from "./admin-password.js";

// Unified database functions that use MongoDB when available
async function getUserById(userId) {

  if (process.env.MONGODB_URI || MONGODB_URI) {

    return await MongoDBFunctions.getUserById(userId);
  } else {

    return await sqliteGetUserById(userId);
  }
}

async function getUserByUsername(username) {
  if (process.env.MONGODB_URI || MONGODB_URI) {
    return await MongoDBFunctions.getUserByUsername(username);
  } else {
    return await sqliteGetUserByUsername(username);
  }
}

async function insertRequest(userId, deliveryAddress, deliveryPostalCode, deliveryDate, deliveryTime, requestAttachmentPath, requestAttachmentName) {
  // Check if MongoDB is available (either via env var or hardcoded URI)
  const { MONGODB_URI } = await import('./mongodb.js');
  if (process.env.MONGODB_URI || MONGODB_URI) {
    console.log('🔍 Using MongoDB for insertRequest');
    return await MongoDBFunctions.insertRequest(userId, deliveryAddress, deliveryPostalCode, deliveryDate, deliveryTime, requestAttachmentPath, requestAttachmentName);
  } else {
    console.log('🔍 Using SQLite for insertRequest');
    return await sqliteInsertRequest(userId, deliveryAddress, deliveryPostalCode, deliveryDate, deliveryTime, requestAttachmentPath, requestAttachmentName);
  }
}

async function insertPickup(requestId, pickupAddress, pickupPostalCode, pickupCloseTime, note, poNumber, deliveryName, pickupName, attachmentPath, attachmentName) {
  // Check if MongoDB is available (either via env var or hardcoded URI)
  const { MONGODB_URI } = await import('./mongodb.js');
  if (process.env.MONGODB_URI || MONGODB_URI) {
    console.log('🔍 Using MongoDB for insertPickup');
    return await MongoDBFunctions.insertPickup(requestId, pickupAddress, pickupPostalCode, pickupCloseTime, note, poNumber, deliveryName, pickupName, attachmentPath, attachmentName);
  } else {
    console.log('🔍 Using SQLite for insertPickup');
    return await sqliteInsertPickup(requestId, pickupAddress, pickupPostalCode, pickupCloseTime, note, poNumber, deliveryName, pickupName, attachmentPath, attachmentName);
  }
}

dotenv.config();

// Handle production environment
if (process.env.NODE_ENV === 'production') {
  console.log('🔧 Running in production mode');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initDb();

// Initialize Google Maps client
const googleMapsClient = new Client({});

// Rate limiting and performance monitoring
const requestCounts = new Map();
const MAX_REQUESTS_PER_MINUTE = 100;
const RATE_LIMIT_WINDOW = 60000; // 1 minute

// Memory usage monitoring
let memoryUsage = {
  lastCheck: Date.now(),
  peakMemory: 0
};

// Performance monitoring
const performanceMetrics = {
  routeCalculations: 0,
  databaseQueries: 0,
  apiCalls: 0,
  errors: 0
};

// Route optimization functions with caching and error handling
const geocodeCache = new Map();
const CACHE_EXPIRY = 24 * 60 * 60 * 1000; // 24 hours

async function geocodeAddress(address) {
  try {
    performanceMetrics.apiCalls++;
    
    // Check cache first
    const cacheKey = address.toLowerCase().trim();
    const cached = geocodeCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_EXPIRY) {
      return cached.data;
    }
    
    // Use API key (from environment or default)
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      console.warn('Google Maps API key not configured');
      return null;
    }
    
    const response = await googleMapsClient.geocode({
      params: {
        address: address,
        key: apiKey,
      },
    });
    
    if (response.data.results && response.data.results.length > 0) {
      const location = response.data.results[0].geometry.location;
      const geocodeData = {
        lat: location.lat,
        lng: location.lng,
        formatted_address: response.data.results[0].formatted_address
      };
      
      // Cache the result
      geocodeCache.set(cacheKey, {
        data: geocodeData,
        timestamp: Date.now()
      });
      
      return geocodeData;
    }
    return null;
  } catch (error) {
    performanceMetrics.errors++;
    console.error('Geocoding error:', error.message);
    return null;
  }
}

// Driver base location
const DRIVER_BASE_LOCATION = "3091 Jarrow Ave, L4X 2C6, Canada";

// Time and distance-based route optimization with pickup-delivery dependencies
function optimizeInterleavedRoute(allStops) {

  if (allStops.length === 0) return [];
  
  // Separate pickups and deliveries with request mapping
  const pickups = allStops.filter(stop => stop.stop_type === 'pickup');
  const deliveries = allStops.filter(stop => stop.stop_type === 'delivery');

  // Base location for distance calculations
  const baseLocation = { address: DRIVER_BASE_LOCATION, lat: 43.6532, lng: -79.3832 }; // Approximate Toronto coords
  
  // Enhanced distance and time estimation function
  function estimateDistanceAndTime(addr1, addr2) {
    if (!addr1 || !addr2) return { distance: 1000, time: 60 }; // Default high values
    
    // Extract postal codes for rough distance estimation
    const postal1 = addr1.match(/[A-Z]\d[A-Z]\s?\d[A-Z]\d/);
    const postal2 = addr2.match(/[A-Z]\d[A-Z]\s?\d[A-Z]\d/);
    
    let distance, time;
    
    if (postal1 && postal2) {
      const p1 = postal1[0].replace(/\s/g, '');
      const p2 = postal2[0].replace(/\s/g, '');
      
      // Same postal code area = close
      if (p1.substring(0, 3) === p2.substring(0, 3)) {
        distance = 5;
        time = 10; // 10 minutes
      } else if (p1.substring(0, 2) === p2.substring(0, 2)) {
        distance = 15;
        time = 25; // 25 minutes
      } else if (p1.substring(0, 1) === p2.substring(0, 1)) {
        distance = 30;
        time = 45; // 45 minutes
      } else {
        distance = 50;
        time = 75; // 75 minutes
      }
    } else {
      distance = 50;
      time = 75;
    }
    
    return { distance, time };
  }
  
  // Calculate combined score (lower is better)
  function calculateScore(distance, time, urgency = 1) {
    // Weight distance and time equally, apply urgency multiplier
    return (distance * 0.5 + time * 0.5) * urgency;
  }
  
  // COMPLETE ROUTE OPTIMIZATION - include ALL stops in final route
  const optimizedRoute = [];
  let currentLocation = baseLocation.address;
  let completedPickupsInRoute = new Set(); // Track pickups completed in this route
  let processedStops = new Set(); // Track all stops we've added to route

  // Continue until we've processed ALL stops
  while (processedStops.size < allStops.length) {
    // RECALCULATE available stops after each decision
    const availablePickups = pickups.filter(pickup =>
      !pickup.completed && !processedStops.has(pickup.id)
    );

    const availableDeliveries = deliveries.filter(delivery => {
      // Delivery is available if its pickup is in the route (completed or scheduled)
      const hasPickupInRoute = pickups.some(pickup => 
        pickup.request_id === delivery.request_id && 
        (pickup.completed || completedPickupsInRoute.has(pickup.id) || processedStops.has(pickup.id))
      );
      return hasPickupInRoute && !processedStops.has(delivery.request_id);
    });

    console.log(`DEBUG: Available pickups: ${availablePickups.length}, Available deliveries: ${availableDeliveries.length}`);
    console.log(`DEBUG: Processed stops: ${processedStops.size}/${allStops.length}`);

    let nextStop = null;
    let bestScore = Infinity;
    
    // Find best pickup (considering time, distance, and urgency)
    availablePickups.forEach((pickup, index) => {
      const { distance, time } = estimateDistanceAndTime(currentLocation, pickup.pickup_address);
      
      // Calculate urgency factor
      let urgency = 1;
      if (pickup.pickup_close_time) {
        const closeTime = new Date(`2000-01-01 ${pickup.pickup_close_time}`);
        const now = new Date(`2000-01-01 ${new Date().getHours()}:${new Date().getMinutes()}`);
        if (closeTime < now) urgency = 0.3; // High urgency - prioritize
        else if (closeTime.getTime() - now.getTime() < 2 * 60 * 60 * 1000) urgency = 0.7; // Medium urgency
      }
      
      const score = calculateScore(distance, time, urgency);
      
      if (score < bestScore) {
        bestScore = score;
        nextStop = { ...pickup, stop_type: 'pickup', isPickup: true, score, distance, time };
      }
    });
    
    // Find best delivery (considering time, distance, and delivery time constraints)
    availableDeliveries.forEach((delivery, index) => {
      const { distance, time } = estimateDistanceAndTime(currentLocation, delivery.delivery_address);
      
      // Calculate urgency based on delivery time
      let urgency = 1;
      if (delivery.delivery_time) {
        const deliveryTime = new Date(`2000-01-01 ${delivery.delivery_time}`);
        const now = new Date(`2000-01-01 ${new Date().getHours()}:${new Date().getMinutes()}`);
        if (deliveryTime < now) urgency = 0.5; // Past delivery time - prioritize
        else if (deliveryTime.getTime() - now.getTime() < 2 * 60 * 60 * 1000) urgency = 0.8; // Soon delivery time
      }
      
      // ADJUSTED: Reduce delivery bonus to favor pickup clustering
      // Only prioritize deliveries when we have many pickups already completed
      // This encourages grouping pickups together before doing deliveries
      const pickupRatio = completedPickupsInRoute.size / Math.max(pickups.length, 1);
      const deliveryPenalty = availablePickups.length > 0 ? 1.5 : 1.0; // Penalize deliveries when pickups are available
      const score = calculateScore(distance, time, urgency) * deliveryPenalty;
      
      console.log(`DEBUG: Delivery ${delivery.request_id} - Score: ${score}, Distance: ${distance}, Time: ${time}, Urgency: ${urgency}, Pickup ratio: ${pickupRatio.toFixed(2)}, Penalty: ${deliveryPenalty}`);
      
      if (score < bestScore) {
        bestScore = score;
        nextStop = { ...delivery, stop_type: 'delivery', isPickup: false, score, distance, time };
        console.log(`DEBUG: Selected delivery ${delivery.request_id} as next stop`);
      }
    });
    
    if (nextStop) {
      optimizedRoute.push(nextStop);
      // Use the correct ID field for processed stops
      const stopId = nextStop.isPickup ? nextStop.id : nextStop.request_id;
      processedStops.add(stopId);
      
      if (nextStop.isPickup) {
        // Mark this pickup as completed in our route
        completedPickupsInRoute.add(nextStop.id);
        currentLocation = nextStop.pickup_address;

      } else {
        currentLocation = nextStop.delivery_address;
        
      }
    } else {
      // No more stops available through normal optimization, force add remaining

      // Force add any remaining pickups
      const remainingPickups = pickups.filter(pickup => !processedStops.has(pickup.id));
      if (remainingPickups.length > 0) {

        remainingPickups.forEach(pickup => {
          optimizedRoute.push({ ...pickup, stop_type: 'pickup', isPickup: true });
          processedStops.add(pickup.id);
          completedPickupsInRoute.add(pickup.id);
        });
        continue;
      }
      
      // Force add any remaining deliveries
      const remainingDeliveries = deliveries.filter(delivery => !processedStops.has(delivery.request_id));
      if (remainingDeliveries.length > 0) {

        remainingDeliveries.forEach(delivery => {
          optimizedRoute.push({ ...delivery, stop_type: 'delivery', isPickup: false });
          processedStops.add(delivery.request_id);
        });
        continue;
      }

      break;
    }
  }

  console.log(`DEBUG: Route sequence: ${optimizedRoute.map((stop, i) => `${i+1}.${stop.stop_type.charAt(0).toUpperCase()}${stop.request_id}`).join(' -> ')}`);

  return optimizedRoute;
}

// Function to calculate postal code similarity for route optimization
function calculatePostalCodeSimilarity(postal1, postal2) {
  if (!postal1 || !postal2) return 0;
  
  // Extract the first 3 characters (forward sortation area)
  const fsa1 = postal1.substring(0, 3).toUpperCase();
  const fsa2 = postal2.substring(0, 3).toUpperCase();
  
  // Same FSA = high similarity
  if (fsa1 === fsa2) return 100;
  
  // Same first letter = medium similarity
  if (fsa1[0] === fsa2[0]) return 50;
  
  // Different areas = low similarity
  return 0;
}

async function optimizeRoute(waypoints) {
  try {
    performanceMetrics.routeCalculations++;
    
    // Validate inputs
    if (!waypoints || waypoints.length === 0) {
      return null;
    }
    
    // Limit waypoints to prevent API overload
    if (waypoints.length > 25) {
      console.warn('Too many waypoints, limiting to 25');
      waypoints = waypoints.slice(0, 25);
    }
    
    // Use API key (from environment or default)
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      console.warn('Google Maps API key not configured');
      return null;
    }
    
    const response = await googleMapsClient.directions({
      params: {
        origin: DRIVER_BASE_LOCATION,
        destination: DRIVER_BASE_LOCATION,
        waypoints: waypoints,
        optimize: true,
        key: apiKey,
      },
    });
    
    if (response.data.routes && response.data.routes.length > 0) {
      return response.data.routes[0];
    }
    return null;
  } catch (error) {
    performanceMetrics.errors++;
    console.error('Route optimization error:', error.message);
    return null;
  }
}

const app = express();

// Security Configuration
const isProduction = process.env.NODE_ENV === 'production';

// Trust proxy for Nginx reverse proxy in production
if (isProduction) {
  app.set('trust proxy', 1);
  console.log('🔧 Trust proxy enabled for production');
}

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      scriptSrcAttr: ["'unsafe-inline'"], // Allow inline event handlers
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
    },
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  }
}));

// Compression middleware
app.use(compression());

// CORS configuration
app.use(cors({
  origin: isProduction ? process.env.ALLOWED_ORIGINS?.split(',') : ['http://localhost:3000'],
  credentials: true,
  optionsSuccessStatus: 200
}));

// Enhanced rate limiting with proxy support
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // 20 login attempts per window (increased for production debugging)
  message: 'Too many login attempts, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  trustProxy: isProduction, // Trust proxy in production
});

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 requests per window
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  trustProxy: isProduction, // Trust proxy in production
});

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use("/public", express.static(path.join(__dirname, "public")));
app.use("/images", express.static(path.join(__dirname, "public/images")));
// MongoDB GridFS handles all file storage - no local file serving needed
// app.use("/uploads", express.static(path.join(__dirname, "uploads")));
// app.use("/attachments", express.static(path.join(__dirname, "attachments")));

// Apply general rate limiting to all routes
app.use(generalLimiter);

// Rate limiting middleware
app.use((req, res, next) => {
  const clientIP = req.ip || req.connection.remoteAddress;
  const now = Date.now();
  
  if (!requestCounts.has(clientIP)) {
    requestCounts.set(clientIP, { count: 0, resetTime: now + RATE_LIMIT_WINDOW });
  }
  
  const clientData = requestCounts.get(clientIP);
  
  if (now > clientData.resetTime) {
    clientData.count = 0;
    clientData.resetTime = now + RATE_LIMIT_WINDOW;
  }
  
  if (clientData.count >= MAX_REQUESTS_PER_MINUTE) {
    return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }
  
  clientData.count++;
  next();
});

// Memory monitoring middleware
app.use((req, res, next) => {
  const now = Date.now();
  if (now - memoryUsage.lastCheck > 30000) { // Check every 30 seconds
    const memUsage = process.memoryUsage();
    memoryUsage.peakMemory = Math.max(memoryUsage.peakMemory, memUsage.heapUsed);
    memoryUsage.lastCheck = now;
    
    // Log warning if memory usage is high
    if (memUsage.heapUsed > 100 * 1024 * 1024) { // 100MB
      console.warn(`High memory usage: ${Math.round(memUsage.heapUsed / 1024 / 1024)}MB`);
    }
  }
  next();
});

app.use(
  session({
    secret: process.env.SESSION_SECRET || "change_this_session_secret",
    resave: false,
    saveUninitialized: false,
    cookie: { 
      httpOnly: true, 
      maxAge: 1000 * 60 * 60 * 8,
      secure: isProduction, // HTTPS only in production
      sameSite: 'strict' // CSRF protection
    },
    name: 'shipping.sid' // Custom session name
  })
);

// Upload configuration now handled by MongoDB GridFS

function requireAuth(req, res, next) {

  if (!req.session.userId) {

    return res.redirect("/login");
  }

  next();
}

// Email functionality removed - no longer sending emails

// Email functionality removed - no longer sending emails

app.get("/", (req, res) => res.redirect("/dashboard"));

// Login
app.get("/login", (req, res) => {
  if (req.session.userId) return res.redirect("/dashboard");
  res.render("login", { error: null, me: null });
});

app.post("/login", authLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  try {

    const user = await getUserByUsername(username.toLowerCase());

    if (!user) {

      return res.render("login", { error: "Invalid credentials", me: null });
    }
    
    // Check for both password field names (password_hash or password)
    const passwordHash = user.password_hash || user.password;
    if (!passwordHash) {

      return res.render("login", { error: "Invalid credentials", me: null });
    }

    const ok = await bcrypt.compare(password, passwordHash);

    if (!ok) {

      return res.render("login", { error: "Invalid credentials", me: null });
    }

    // Convert ObjectId to string for session storage
    req.session.userId = user.id.toString();

    // Explicitly save the session before redirecting
    req.session.save((err) => {
      if (err) {
        console.error('DEBUG: Session save error:', err);
        return res.render("login", { error: "Session error. Try again.", me: null });
      }

      res.redirect("/dashboard");
    });
  } catch (err) {
    console.error("Login error:", err);
    res.render("login", { error: "Something went wrong. Try again.", me: null });
  }
});

app.post("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/login"));
});

// Dashboard
app.get("/dashboard", requireAuth, async (req, res) => {

  const me = await getUserById(req.session.userId);

  if (!me) {

    return res.redirect("/login");
  }
  res.render("dashboard", { me, isDashboard: true });
});

// Create form (pickup section first)
app.get("/request/new", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    // Only users, managers, and admins can create new requests
    if (me.role === "driver") {
      return res.status(403).send("Drivers cannot create new requests.");
    }
    console.log("Rendering new_request page for user:", me.username);
    res.render("new_request", { me, base: process.env.BASE_URL || "" });
  } catch (error) {
    console.error("Error in /request/new route:", error);
    res.status(500).send("Internal server error");
  }
});

// Test route to check if server is responding to POST requests
app.post("/test", (req, res) => {

  res.json({ message: 'Test route working' });
});

// Test route with authentication
app.post("/test-auth", requireAuth, (req, res) => {

  res.json({ message: 'Test auth route working', userId: req.session.userId });
});

// Create request with simplified validation
app.post("/request/create", requireAuth, upload.any(), async (req, res) => {
  try {

    console.log('DEBUG: Request body keys:', Object.keys(req.body));

    console.log('DEBUG: Full request body object:', JSON.stringify(req.body, null, 2));
    
    // CRITICAL DEBUG: Check if ANY files are being received
    if (!req.files || req.files.length === 0) {
      console.log('🚨 CRITICAL: NO FILES RECEIVED AT ALL!');
      console.log('🚨 This means the file upload middleware is not working');
      console.log('🚨 Check if the form has enctype="multipart/form-data"');
      console.log('🚨 Check if the file input has a file selected');
    } else {
      console.log('✅ FILES RECEIVED:', req.files.length);
      req.files.forEach((file, index) => {
        console.log(`✅ File ${index + 1}:`, {
          fieldname: file.fieldname,
          originalname: file.originalname,
          filename: file.filename,
          size: file.size,
          fileId: file.fileId
        });
      });
    }

    const me = await getUserById(req.session.userId);

    if (!me) {

      return res.status(401).send("User not found. Please log in again.");
    }
    
    // Only users, managers, and admins can create new requests
    if (me.role === "driver") {
      return res.status(403).send("Drivers cannot create new requests.");
    }
    // Extract delivery information from form

    console.log('DEBUG: All req.body keys:', Object.keys(req.body));
    
    let delivery_address = req.body.delivery_address;
    
    // Handle delivery_address if it's an array (take the first non-empty element)
    if (Array.isArray(delivery_address)) {

      // Find the first non-empty element
      delivery_address = delivery_address.find(addr => addr && addr.trim() !== '') || delivery_address[0] || '';

    }
    
    // Ensure delivery_address is a string and not empty
    if (delivery_address && typeof delivery_address === 'string') {
      delivery_address = delivery_address.trim();
    }
    
    // If delivery_address_type is 'new' and no delivery_address, build from individual fields
    if (req.body.delivery_address_type === 'new' && (!delivery_address || delivery_address === 'new' || delivery_address === '')) {
      let builtAddress = '';
      if (req.body.delivery_street_number) builtAddress += req.body.delivery_street_number + ' ';
      if (req.body.delivery_street_name) builtAddress += req.body.delivery_street_name;
      if (req.body.delivery_unit) builtAddress += ', ' + req.body.delivery_unit;
      if (req.body.delivery_city) builtAddress += ', ' + req.body.delivery_city;
      if (req.body.delivery_postal_code) builtAddress += ', ' + req.body.delivery_postal_code;
      
      if (builtAddress.trim()) {
        delivery_address = builtAddress.trim();

      }
    }
    let delivery_date = req.body.delivery_date;
    let delivery_time = req.body.delivery_time;
    
    // Handle delivery_date if it's an array (take the first element)
    if (Array.isArray(delivery_date)) {

      delivery_date = delivery_date[0] || '';

    }
    
    // Handle delivery_time if it's an array (take the first element)
    if (Array.isArray(delivery_time)) {

      delivery_time = delivery_time[0] || '';

    }
    
    // Ensure they are strings and trimmed
    if (delivery_date && typeof delivery_date === 'string') {
      delivery_date = delivery_date.trim();
    }
    if (delivery_time && typeof delivery_time === 'string') {
      delivery_time = delivery_time.trim();
    }

    // Debug logging
    console.log('Request body:', {
      delivery_address,
      delivery_date,
      delivery_time,
      pickup_address: req.body.pickup_address,
      pickup_addresses_found: Object.keys(req.body).filter(key => key.includes('pickup')),
      all_keys: Object.keys(req.body)
    });

    if (!delivery_address || !delivery_date) {

      return res.status(400).send(`<script>alert('Missing required fields: ${!delivery_address ? 'Delivery Address' : ''} ${!delivery_date ? 'Delivery Date' : ''}'); window.history.back();</script>`);
    }

    // Basic date validation
    if (delivery_date && isNaN(new Date(delivery_date))) {
      return res.status(400).send(`<script>alert('Invalid delivery date format. Please use the date picker.'); window.history.back();</script>`);
    }

    // Validate that delivery date is not before pickup dates
    const deliveryDateTime = new Date(`${delivery_date}T${delivery_time || '23:59'}`);
    
    // Check pickup dates
    const pickupDates = Array.isArray(req.body.pickup_date) ? req.body.pickup_date : [req.body.pickup_date];
    const pickupTimes = Array.isArray(req.body.pickup_time) ? req.body.pickup_time : [req.body.pickup_time];

    for (let i = 0; i < pickupDates.length; i++) {
      const pickupDate = pickupDates[i];
      const pickupTime = pickupTimes[i] || '23:59';

      if (pickupDate) {
        const pickupDateTime = new Date(`${pickupDate}T${pickupTime}`);

        if (deliveryDateTime < pickupDateTime) {

          return res.status(400).send(`<script>alert('Delivery date/time cannot be before pickup #${i + 1} date/time. Please adjust your dates.'); window.history.back();</script>`);
        }
      }
    }

    // Normalize arrays - check for pickup_address or build from individual fields
    let pickupAddresses = [];

    console.log('  pickup_address:', req.body.pickup_address);
    console.log('  pickup_address_type:', req.body.pickup_address_type);
    console.log('  pickup_street_number:', req.body.pickup_street_number);
    console.log('  pickup_street_name:', req.body.pickup_street_name);
    console.log('  pickup_unit:', req.body.pickup_unit);
    console.log('  pickup_city:', req.body.pickup_city);
    console.log('  pickup_postal_code:', req.body.pickup_postal_code);
    
    // Get pickup address types to handle existing addresses
    const pickupAddressTypes = Array.isArray(req.body.pickup_address_type) 
      ? req.body.pickup_address_type 
      : [req.body.pickup_address_type || ''];
    
    // Define variables outside the if/else block so they're accessible throughout
    const streetNumbers = Array.isArray(req.body.pickup_street_number) ? req.body.pickup_street_number : [req.body.pickup_street_number || ''];
    const streetNames = Array.isArray(req.body.pickup_street_name) ? req.body.pickup_street_name : [req.body.pickup_street_name || ''];
    const units = Array.isArray(req.body.pickup_unit) ? req.body.pickup_unit : [req.body.pickup_unit || ''];
    const cities = Array.isArray(req.body.pickup_city) ? req.body.pickup_city : [req.body.pickup_city || ''];
    const postalCodes = Array.isArray(req.body.pickup_postal_code) ? req.body.pickup_postal_code : [req.body.pickup_postal_code || ''];
    
    // Check if we have pickup_address data and if any are 'new' type
    const hasNewAddresses = pickupAddressTypes.some(type => type === 'new');
    const hasValidPickupAddress = req.body.pickup_address && 
      Array.isArray(req.body.pickup_address) && 
      req.body.pickup_address.some(addr => addr && addr.trim() !== '');
    
    // TEMPORARY SIMPLIFIED LOGIC FOR DEBUGGING

    // Get pickup addresses - keep empty strings for "new" addresses that will be built from individual fields
    if (req.body.pickup_address && Array.isArray(req.body.pickup_address)) {
      // Don't filter out empty strings yet - we might build addresses from individual fields
      pickupAddresses = req.body.pickup_address;
    } else if (req.body.pickup_address) {
      pickupAddresses = [req.body.pickup_address];
    } else {
      pickupAddresses = [];
    }

    let pickupNames = Array.isArray(req.body.pickup_name)
      ? req.body.pickup_name
      : req.body.pickup_name ? [req.body.pickup_name] : [];
    let pickupNicknames = Array.isArray(req.body.pickup_nickname)
      ? req.body.pickup_nickname
      : req.body.pickup_nickname ? [req.body.pickup_nickname] : [];
    let pickupPostalCodes = Array.isArray(req.body.pickup_postal_code)
      ? req.body.pickup_postal_code
      : req.body.pickup_postal_code ? [req.body.pickup_postal_code] : [];
    let pickupCloseTimes = Array.isArray(req.body.pickup_close_time)
      ? req.body.pickup_close_time
      : req.body.pickup_close_time ? [req.body.pickup_close_time] : [];
    let pickupNotes = Array.isArray(req.body.pickup_note)
      ? req.body.pickup_note
      : req.body.pickup_note ? [req.body.pickup_note] : [];
    let pickupPoNumbers = Array.isArray(req.body.pickup_po_number)
      ? req.body.pickup_po_number
      : req.body.pickup_po_number ? [req.body.pickup_po_number] : [];
    let pickupDeliveryNames = Array.isArray(req.body.pickup_delivery_name)
      ? req.body.pickup_delivery_name
      : req.body.pickup_delivery_name ? [req.body.pickup_delivery_name] : [];
    
    // Handle new individual address fields
    let pickupStreetNumbers = Array.isArray(req.body.pickup_street_number)
      ? req.body.pickup_street_number
      : req.body.pickup_street_number ? [req.body.pickup_street_number] : [];
    let pickupStreetNames = Array.isArray(req.body.pickup_street_name)
      ? req.body.pickup_street_name
      : req.body.pickup_street_name ? [req.body.pickup_street_name] : [];
    let pickupUnits = Array.isArray(req.body.pickup_unit)
      ? req.body.pickup_unit
      : req.body.pickup_unit ? [req.body.pickup_unit] : [];
    let pickupCities = Array.isArray(req.body.pickup_city)
      ? req.body.pickup_city
      : req.body.pickup_city ? [req.body.pickup_city] : [];

    // Max 10 pickups server-side
    if (pickupAddresses.length > 10) pickupAddresses = pickupAddresses.slice(0, 10);

    // Request-level attachments are not supported in current form
    let requestAttachmentPath = null;
    let requestAttachmentName = null;
    
    // Handle pickup attachments
    let pickupAttachments = [];
    let pickupAttachmentFiles = [];
    
    console.log('DEBUG: Request files:', req.files ? req.files.map(f => ({ fieldname: f.fieldname, filename: f.filename, originalname: f.originalname, size: f.size, fileId: f.fileId })) : 'No files');

    console.log('DEBUG: All fieldnames received:', req.files ? req.files.map(f => f.fieldname) : 'No files');

    if (req.files) {

      req.files.forEach((file, index) => {
        console.log(`  File ${index}: fieldname="${file.fieldname}", fileId="${file.fileId}", originalname="${file.originalname}"`);
        console.log(`    - Contains 'pickup': ${file.fieldname.includes('pickup')}`);
        console.log(`    - Contains 'attachment': ${file.fieldname.includes('attachment')}`);
        console.log(`    - Contains 'attachement': ${file.fieldname.includes('attachement')}`);
        console.log(`    - Ends with '[]': ${file.fieldname.endsWith('[]')}`);
      });
    }

    if (!req.files || req.files.length === 0) {

    } else {

    }
    
    try {
      if (req.files && req.files.length > 0) {
        // Files are already saved to GridFS by the storage engine
        // Just process them for pickup attachments
        
        // Process pickup attachments with more flexible fieldname pattern matching
        pickupAttachmentFiles = req.files.filter(file => file.fieldname && 
          (file.fieldname.includes('pickup_attachment_') || file.fieldname.includes('pickup_attachement_')) && 
          file.fieldname.endsWith('[]'));

        console.log('DEBUG: All file fieldnames:', req.files.map(f => f.fieldname));
        console.log('DEBUG: Pickup attachment files:', pickupAttachmentFiles.map(f => ({ fieldname: f.fieldname, originalName: f.originalName, fileId: f.fileId })));
        
        pickupAttachmentFiles.forEach((file, index) => {
          // Extract pickup index from fieldname with multiple regex patterns
          let pickupIndex = index; // Default fallback
          
          // Try multiple regex patterns to handle various fieldname formats
          const patterns = [
            /pickup_attach[e]?ment_(\d+)\[\]/,  // Standard patterns
            /pickup_attach[e]?ment_(\d+)/,      // Without brackets
            /attachment_(\d+)/,                 // Simplified pattern
            /attachement_(\d+)/                 // Typo pattern
          ];
          
          for (const pattern of patterns) {
            const match = file.fieldname.match(pattern);
            if (match) {
              pickupIndex = parseInt(match[1]);
              break;
            }
          }
          
          // Fix: Map non-sequential indices to sequential pickup indices
          // If we have pickup_attachment_2[] but only 2 pickups (indices 0,1), map it to index 1
          if (pickupIndex >= pickupAddresses.length) {

            pickupIndex = pickupAddresses.length - 1;
          }

          console.log(`DEBUG: All regex tests:`, patterns.map(p => ({ pattern: p.source, matches: p.test(file.fieldname) })));
          
          pickupAttachments.push({
            fileId: file.fileId, // Use fileId from GridFS storage
            name: file.originalName, // Use originalName from GridFS storage
            index: pickupIndex
          });

        });

      } else {

      }
    } catch (fileError) {
      console.error('DEBUG: Error processing attachments:', fileError);
      // Continue without attachment if there's an error
    }

    const requestResult = await insertRequest(me.id, delivery_address, req.body.delivery_postal_code, delivery_date, delivery_time || null, requestAttachmentPath, requestAttachmentName);
    const requestId = requestResult.id;

    console.log('DEBUG: RequestId toString():', requestId.toString());

    // Track delivery address usage (only for SQLite)
    if (!process.env.MONGODB_URI && !MONGODB_URI) {
      await trackDeliveryAddress(delivery_address, req.body.delivery_contact_name || '', req.body.delivery_postal_code || '', req.body.delivery_nickname || '');
    } else {
      
    }

    const filesByField = Object.fromEntries((req.files || []).map((f) => [f.fieldname, f]));

    for (let i = 0; i < pickupAddresses.length && i < 10; i++) {

      const addr = (pickupAddresses[i] || "").trim();
      
      // Build address from individual fields if available (for "new" addresses)
      let fullAddress = addr;
      const streetNumber = (pickupStreetNumbers[i] || "").trim();
      const streetName = (pickupStreetNames[i] || "").trim();
      const unit = (pickupUnits[i] || "").trim();
      const city = (pickupCities && pickupCities[i]) ? pickupCities[i].trim() : "";
      const postalCode = (pickupPostalCodes[i] || "").trim() || null;
      
      if (streetNumber && streetName) {
        fullAddress = streetNumber + " " + streetName;
        if (unit) fullAddress += ", " + unit;
        if (city) fullAddress += ", " + city;
        if (postalCode) fullAddress += ", " + postalCode;
      }

      // Skip if we still don't have a valid address
      if (!fullAddress || fullAddress.trim() === "") {
        continue;
      }
      
      const name = (pickupNames[i] || "").trim() || null;
      const nickname = (pickupNicknames[i] || "").trim() || null;
      const close = (pickupCloseTimes[i] || "").trim() || null;
      const note = (pickupNotes[i] || "").trim() || null;
      const poNumber = (pickupPoNumbers[i] || "").trim() || null;
      const deliveryName = (pickupDeliveryNames[i] || "").trim() || null;
      // Get attachment for this pickup (if any)
      const pickupAttachment = pickupAttachments.find(att => att.index === i);
      const file = pickupAttachment ? { fileId: pickupAttachment.fileId, originalname: pickupAttachment.name } : null;

      console.log(`DEBUG: Looking for pickup index ${i} in attachments:`, pickupAttachments.map(att => ({ index: att.index, fileId: att.fileId })));
      console.log(`DEBUG: All attachment indices:`, pickupAttachments.map(att => att.index));

      // Track address usage
      if (process.env.MONGODB_URI || MONGODB_URI) {
        await MongoDBFunctions.trackPickupAddress(fullAddress, name, postalCode, nickname);
      } else {
        await trackPickupAddress(fullAddress, name, postalCode, nickname);
      }

      const attachmentPath = pickupAttachment ? pickupAttachment.fileId : null;
      const attachmentName = pickupAttachment ? pickupAttachment.name : null;

      const pickupId = await insertPickup(
        requestId.toString(), // Ensure requestId is a string
        fullAddress,
        postalCode,
        close,
        note,
        poNumber,
        deliveryName,
        name,
        attachmentPath,
        attachmentName
      );

    }

    // Build email (includes delivery_time and pickup notes)
    let details;
    if (process.env.MONGODB_URI || MONGODB_URI) {
      // MongoDB version - use the request object we already have
      const user = await getUserById(requestResult.user_id);
      details = {
        id: requestResult.id,
        delivery_address: requestResult.delivery_address,
        delivery_date: requestResult.delivery_date,
        delivery_time: requestResult.delivery_time,
        status: requestResult.status,
        created_at: requestResult.created_at,
        user_name: user.display_name,
        user_email: user.accountDetails?.email || ''
      };
    } else {
      // SQLite version
      details = await new Promise((resolve, reject) => {
        db.all(
          `SELECT r.id, r.delivery_address, r.delivery_date, r.delivery_time, r.status, r.created_at, u.display_name AS user_name, u.email AS user_email
           FROM requests r JOIN users u ON r.user_id = u.id
           WHERE r.id = ?`,
          [requestId],
          (err, rows) => (err ? reject(err) : resolve(rows[0]))
        );
      });
    }

    let pickups;
    if (process.env.MONGODB_URI || MONGODB_URI) {
      // MongoDB version
      pickups = await MongoDBFunctions.getPickupsByRequestId(requestId);
    } else {
      // SQLite version
      pickups = await new Promise((resolve, reject) => {
        db.all(`SELECT * FROM pickups WHERE request_id = ?`, [requestId], (err, rows) =>
          err ? reject(err) : resolve(rows)
        );
      });
    }

    const attachments = pickups
      .filter((p) => p.attachment_path || p.fileId)
      .map((p) => {
        let attachmentPath;
        
        // Check if it's a legacy file path (string containing '/')
        if (p.attachment_path && typeof p.attachment_path === 'string' && p.attachment_path.includes('/')) {
          attachmentPath = path.join(__dirname, p.attachment_path);
        } else {
          // It's a GridFS fileId (either in p.fileId or p.attachment_path)
          const fileId = p.fileId || p.attachment_path;
          attachmentPath = `/api/files/${fileId}`;
        }
        
        return {
          filename: p.attachment_name || p.name || "attachment",
          path: attachmentPath
        };
      });

    const html = `
      <h2>New Shipping Request #${details.id}</h2>
      <p><b>Created By:</b> ${details.user_name}</p>
      <p><b>Delivery Address:</b> ${details.delivery_address}</p>
      <p><b>Delivery Date:</b> ${details.delivery_date}</p>
      <p><b>Delivery Time:</b> ${details.delivery_time || "-"}</p>
      <h3>Pickups</h3>
      <ol>
        ${pickups.map(p => `
          <li>
            <b>Pickup Address:</b> ${p.pickup_address}<br/>
            <b>Close Time:</b> ${p.pickup_close_time || "-"}<br/>
            <b>Note:</b> ${p.note || "-"}<br/>
            <b>Attachment:</b> ${p.attachment_name ? p.attachment_name : "None"}
          </li>
        `).join("")}
      </ol>`;

    // Email functionality removed - just show success message with debugging
    const debugInfo = {
      filesReceived: req.files ? req.files.length : 0,
      fileFieldnames: req.files ? req.files.map(f => f.fieldname) : [],
      pickupAttachmentFiles: pickupAttachmentFiles.length,
      pickupAttachments: pickupAttachments,
      pickupAddressesFound: pickupAddresses.length,
      pickupAddresses: pickupAddresses,
      hasValidPickupAddress: req.body.pickup_address && Array.isArray(req.body.pickup_address) && req.body.pickup_address.some(addr => addr && addr.trim() !== ''),
      pickupAddressTypes: pickupAddressTypes
    };
    res.send(`<script>
      alert('Request #${details.id} has been created successfully!');
      window.location.href='/requests';
    </script>`);
  } catch (err) {
    console.error("Create request error:", err);
    const msg = err?.message?.includes("File too large")
      ? "One or more attachments exceed 3 MB."
      : err?.message || "Error creating request.";
    res.status(400).send(msg);
  }
});

// Get frequent pickup addresses for form suggestions  
app.get("/api/frequent-pickup-addresses", requireAuth, async (req, res) => {
  try {
    performanceMetrics.databaseQueries++;
    let addresses;
    if (process.env.MONGODB_URI || MONGODB_URI) {
      addresses = await MongoDBFunctions.getFrequentPickupAddresses(20);
    } else {
      addresses = await getFrequentPickupAddresses(20);
    }
    res.json(addresses);
  } catch (err) {
    performanceMetrics.errors++;
    console.error("Get frequent pickup addresses error:", err);
    res.status(500).json({ error: "Error fetching frequent pickup addresses." });
  }
});

// Get frequent delivery addresses for form suggestions
app.get("/api/frequent-delivery-addresses", requireAuth, async (req, res) => {
  try {
    performanceMetrics.databaseQueries++;
    let addresses;
    if (process.env.MONGODB_URI || MONGODB_URI) {
      addresses = await MongoDBFunctions.getFrequentDeliveryAddresses(20);
    } else {
      addresses = await getFrequentDeliveryAddresses(20);
    }
    res.json(addresses);
  } catch (err) {
    performanceMetrics.errors++;
    console.error("Error fetching frequent delivery addresses:", err);
    res.status(500).json({ error: "Error fetching frequent delivery addresses." });
  }
});

// Performance monitoring endpoint (admin only)
app.get("/api/performance", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).json({ error: "Only admins can access performance data." });
    }
    
    const memUsage = process.memoryUsage();
    const uptime = process.uptime();
    
    res.json({
      success: true,
      performance: {
        ...performanceMetrics,
        memory: {
          used: Math.round(memUsage.heapUsed / 1024 / 1024),
          total: Math.round(memUsage.heapTotal / 1024 / 1024),
          external: Math.round(memUsage.external / 1024 / 1024),
          peak: Math.round(memoryUsage.peakMemory / 1024 / 1024)
        },
        uptime: Math.round(uptime),
        cache: {
          geocodeEntries: geocodeCache.size
        }
      }
    });
  } catch (err) {
    performanceMetrics.errors++;
    console.error("Performance monitoring error:", err);
    res.status(500).json({ error: "Error fetching performance data." });
  }
});

// Debug endpoint to check requests in database (admin only)
app.get("/api/debug/requests", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).json({ error: "Only admins can access debug data." });
    }
    
    let requests = [];
    if (process.env.MONGODB_URI) {
      const MongoDBFunctions = (await import('./mongodb-functions.js')).default;
      requests = await MongoDBFunctions.getAllRequests();
    } else {
      requests = await getAllRequests();
    }
    
    // Return only essential info for debugging
    const debugRequests = requests.map(req => ({
      id: req.id || req._id,
      _id: req._id,
      status: req.status,
      delivery_address: req.delivery_address,
      created_at: req.created_at,
      user_name: req.user_name
    }));
    
    res.json({
      success: true,
      count: debugRequests.length,
      requests: debugRequests,
      database: process.env.MONGODB_URI ? 'MongoDB' : 'SQLite'
    });
  } catch (err) {
    console.error("Debug requests error:", err);
    res.status(500).json({ error: "Error fetching debug data." });
  }
});

// Account management endpoints
app.get("/api/account", requireAuth, async (req, res) => {
  try {
    if (process.env.MONGODB_URI || MONGODB_URI) {
      const accountDetails = await MongoDBFunctions.getUserAccountDetails(req.session.user.id);
      res.json(accountDetails);
    } else {
      res.json({ error: "Account details not available in SQLite mode" });
    }
  } catch (error) {
    console.error("Error getting account details:", error);
    res.status(500).json({ error: "Failed to get account details" });
  }
});

app.put("/api/account", requireAuth, async (req, res) => {
  try {
    if (process.env.MONGODB_URI || MONGODB_URI) {
      const success = await MongoDBFunctions.updateUserAccountDetails(
        req.session.user.id, 
        req.body
      );
      
      if (success) {
        res.json({ message: "Account details updated successfully" });
      } else {
        res.status(400).json({ error: "Failed to update account details" });
      }
    } else {
      res.status(400).json({ error: "Account updates not available in SQLite mode" });
    }
  } catch (error) {
    console.error("Error updating account details:", error);
    res.status(500).json({ error: "Failed to update account details" });
  }
});

// File download endpoint
app.get("/api/files/:fileId", requireAuth, async (req, res) => {
  try {
    if (process.env.MONGODB_URI || MONGODB_URI) {
      // Get file metadata first
      const fileMetadata = await MongoDBFunctions.getFileMetadata(req.params.fileId);
      if (!fileMetadata) {
        return res.status(404).json({ error: "File not found" });
      }
      
      // Get file buffer from GridFS
      const fileBuffer = await MongoDBFunctions.getFileFromGridFS(req.params.fileId);
      
      // Set appropriate headers
      const originalName = fileMetadata.metadata?.originalName || fileMetadata.filename;
      const contentType = getContentType(originalName);
      
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `inline; filename="${originalName}"`);
      res.setHeader('Content-Length', fileBuffer.length);
      
      res.send(fileBuffer);
    } else {
      res.status(400).json({ error: "File downloads not available in SQLite mode" });
    }
  } catch (error) {
    console.error("Error downloading file:", error);
    res.status(404).json({ error: "File not found" });
  }
});

// Helper function to determine content type based on file extension
function getContentType(filename) {
  const ext = filename.toLowerCase().split('.').pop();
  const contentTypes = {
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'png': 'image/png',
    'gif': 'image/gif',
    'pdf': 'application/pdf',
    'doc': 'application/msword',
    'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'txt': 'text/plain'
  };
  return contentTypes[ext] || 'application/octet-stream';
}

// Manual cleanup endpoint (admin only)
app.post("/api/cleanup", requireAuth, async (req, res) => {
  if (req.session.user.role !== "admin") {
    return res.status(403).json({ error: "Access denied" });
  }
  
  try {
    if (process.env.MONGODB_URI || MONGODB_URI) {
      const result = await CleanupService.runFullCleanup();
      res.json({ 
        message: "Cleanup completed successfully",
        deletedRequests: result.deletedRequests,
        deletedFiles: result.deletedFiles
      });
    } else {
      res.status(400).json({ error: "Cleanup not available in SQLite mode" });
    }
  } catch (error) {
    console.error("Error during manual cleanup:", error);
    res.status(500).json({ error: "Cleanup failed" });
  }
});

// Complete database cleanup endpoint (removes all data except admin user)
app.post("/api/cleanup-all", requireAuth, async (req, res) => {
  if (req.session.user.role !== "admin") {
    return res.status(403).json({ error: "Access denied" });
  }
  
  try {
    if (process.env.MONGODB_URI || MONGODB_URI) {
      // Import and run the web cleanup function
      const { performWebCleanup } = await import('./web-cleanup.js');
      const result = await performWebCleanup();
      
      if (result.success) {
        res.json({
          success: true,
          message: "Complete database cleanup completed successfully",
          adminPreserved: result.adminPreserved,
          cleanupResults: result.cleanupResults,
          adminCredentials: {
            username: "admin",
            password: "(unchanged — set with ADMIN_PASSWORD)"
          }
        });
      } else {
        res.status(500).json({
          success: false,
          message: result.message,
          error: result.error
        });
      }
    } else {
      res.status(400).json({ error: "Complete cleanup not available in SQLite mode" });
    }
  } catch (error) {
    console.error("Error during complete cleanup:", error);
    res.status(500).json({ error: "Complete cleanup failed: " + error.message });
  }
});

// Recalculate optimized route (called when Optimize button is pressed)
app.post("/api/driver/recalculate-route", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "driver") {
      return res.status(403).json({ error: "Only drivers can recalculate routes." });
    }

    // Get all active requests with pickups (same logic as main route endpoint)
    const requests = await getActiveRequests();
    const requestsWithPickups = await Promise.all(requests.map(async (request) => {
      const pickups = await new Promise((resolve, reject) => {
        db.all(`SELECT * FROM pickups WHERE request_id = ?`, [request.id], (err, rows) =>
          err ? reject(err) : resolve(rows)
        );
      });
      return { ...request, pickups };
    }));

    // Get today's date for filtering
    const today = new Date().toISOString().split('T')[0];
    
    // Filter for today's and past pickups/deliveries only
    const allPickups = [];
    const allDeliveries = [];

    requestsWithPickups.forEach(request => {
      if (request.status === 'ACTIVE' && !request.delivery_completed && request.delivery_date <= today) {
        // Add pending pickups (exclude completed ones)
        request.pickups.forEach(pickup => {
          if (!pickup.completed) {
            allPickups.push({
              ...pickup,
              request_id: request.id,
              delivery_address: request.delivery_address,
              delivery_date: request.delivery_date,
              delivery_time: request.delivery_time,
              user_name: request.user_name
            });
          }
        });

        // Add delivery location (exclude if delivery is already completed)
        if (!request.delivery_completed) {
          allDeliveries.push({
            request_id: request.id,
            delivery_address: request.delivery_address,
            delivery_date: request.delivery_date,
            delivery_time: request.delivery_time,
            user_name: request.user_name,
            pickup_count: request.pickups.length,
            completed_pickups: request.pickups.filter(p => p.completed).length
          });
        }
      }
    });

    // Geocode all addresses
    const geocodedPickups = await Promise.all(allPickups.map(async (pickup) => {
      const geocoded = await geocodeAddress(pickup.pickup_address);
      return {
        ...pickup,
        coordinates: geocoded,
        stop_type: 'pickup'
      };
    }));

    const geocodedDeliveries = await Promise.all(allDeliveries.map(async (delivery) => {
      const geocoded = await geocodeAddress(delivery.delivery_address);
      return {
        ...delivery,
        coordinates: geocoded,
        stop_type: 'delivery'
      };
    }));

    // Combine all stops and optimize
    const allStops = [...geocodedPickups, ...geocodedDeliveries];
    const sortedStops = optimizeInterleavedRoute(allStops);

    // Return the optimized route data
    res.json({
      success: true,
      message: "Route recalculated successfully",
      route: sortedStops,
      stats: {
        totalStops: sortedStops.length,
        pickups: allPickups.length,
        deliveries: allDeliveries.length,
        recalculatedAt: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error("Error recalculating route:", error);
    res.status(500).json({ error: "Failed to recalculate route" });
  }
});

// Get route content for popup display (without sending email)
app.get("/api/driver/route-content", requireAuth, async (req, res) => {
  try {
    performanceMetrics.databaseQueries++;
    const me = await getUserById(req.session.userId);
    if (me.role !== "driver") {
      return res.status(403).json({ error: "Only drivers can access route content." });
    }

    // Get all active requests with their pickups
    const requests = await getActiveRequests();
    const requestsWithPickups = await Promise.all(requests.map(async (request) => {
      const pickups = await new Promise((resolve, reject) => {
        db.all(
          `SELECT p.*, r.delivery_address, r.delivery_date, r.delivery_time, r.delivery_postal_code, u.display_name as user_name
           FROM pickups p 
           JOIN requests r ON p.request_id = r.id 
           JOIN users u ON r.user_id = u.id 
           WHERE p.request_id = ?`,
          [request.id],
          (err, rows) => (err ? reject(err) : resolve(rows))
        );
      });
      return { ...request, pickups };
    }));

    // Group by delivery address to identify ready-for-delivery requests
    const deliveryGroups = new Map();
    const readyForDelivery = [];

    requestsWithPickups.forEach(request => {
      if (request.pickups.length === 0) return;
      
      const key = `${request.delivery_address}|${request.delivery_date}`;
      if (!deliveryGroups.has(key)) {
        deliveryGroups.set(key, {
          request_id: request.id,
          delivery_address: request.delivery_address,
          delivery_date: request.delivery_date,
          delivery_time: request.delivery_time,
          delivery_postal_code: request.delivery_postal_code,
          user_name: request.pickups[0].user_name,
          pickups: []
        });
      }
      deliveryGroups.get(key).pickups.push(...request.pickups);
    });

    // Check for ready-for-delivery requests
    for (const [deliveryAddress, group] of deliveryGroups) {
      const allPickupsComplete = group.pickups.every(p => p.completed);
      if (allPickupsComplete && group.pickups.length > 0) {
        readyForDelivery.push({
          request_id: group.request_id,
          delivery_address: group.delivery_address,
          delivery_date: group.delivery_date,
          delivery_time: group.delivery_time,
          delivery_postal_code: group.delivery_postal_code,
          user_name: group.user_name
        });
      }
    }

    // Get all pending pickups sorted by postal code proximity to base, then close time, then delivery date
    const allPendingPickups = [];
    for (const [deliveryAddress, group] of deliveryGroups) {
      const pendingPickups = group.pickups.filter(p => !p.completed);
      pendingPickups.forEach(pickup => {
        allPendingPickups.push({
          ...pickup,
          delivery_address: group.delivery_address,
          delivery_date: group.delivery_date,
          delivery_time: group.delivery_time,
          delivery_postal_code: group.delivery_postal_code,
          request_id: group.request_id,
          user_name: group.user_name
        });
      });
    }

    // Sort pickups by postal code proximity to base, then close time, then delivery date
    allPendingPickups.sort((a, b) => {
      // First sort by postal code proximity to base (L4X 2C6)
      const basePostal = "L4X 2C6";
      const aPostal = a.pickup_postal_code || "";
      const bPostal = b.pickup_postal_code || "";
      
      // If both have postal codes, sort by postal code similarity to base
      if (aPostal && bPostal) {
        const aSimilarity = calculatePostalCodeSimilarity(aPostal, basePostal);
        const bSimilarity = calculatePostalCodeSimilarity(bPostal, basePostal);
        if (aSimilarity !== bSimilarity) {
          return bSimilarity - aSimilarity; // Higher similarity first
        }
      }
      
      // Then by close time
      if (a.pickup_close_time && b.pickup_close_time) {
        const timeA = new Date(`2000-01-01 ${a.pickup_close_time}`);
        const timeB = new Date(`2000-01-01 ${b.pickup_close_time}`);
        return timeA - timeB;
      }
      
      // Finally by delivery date
      return new Date(a.delivery_date) - new Date(b.delivery_date);
    });

    // Generate route content
    let routeContent = `
      <h2>🗺️ Driver Route Guide - Step by Step</h2>
      <p><strong>Driver:</strong> ${me.display_name}</p>
      <p><strong>Date:</strong> ${new Date().toLocaleString()}</p>
      
      <div style="background: #e8f4fd; padding: 15px; margin: 15px 0; border: 2px solid #3498db; border-radius: 8px; text-align: center;">
        <h3>🏠 Base Location</h3>
        <p><strong>3091 Jarrow Ave, L4X 2C6, Canada</strong></p>
        <p>Start and end your route at this location</p>
      </div>
      
      <p><strong>Instructions:</strong> Follow this optimized route step by step. You can deliver packages as soon as all required pickups are completed. Start and end at the base location.</p>
      <hr>
    `;

    // Add start point
    routeContent += `
      <div style="background: #e3f2fd; padding: 15px; margin: 10px 0; border-left: 4px solid #007bff; border-radius: 4px;">
        <h3>🚀 START: 3091 Jarrow Ave, L4X 2C6, Canada</h3>
        <p>Begin your route from the base location</p>
      </div>
    `;

    // Generate step-by-step instructions using optimized route
    let stepNumber = 1;
    for (const stop of sortedStops) {
      if (stop.stop_type === 'pickup') {
        routeContent += `
          <div style="background: #f8f9fa; padding: 15px; margin: 10px 0; border-left: 4px solid #007bff; border-radius: 4px;">
            <h3>📍 STEP ${stepNumber}: PICKUP</h3>
            <p><strong>Pickup Address:</strong> ${stop.pickup_address}</p>
            ${stop.pickup_postal_code ? `<p><strong>📮 Postal Code:</strong> ${stop.pickup_postal_code}</p>` : ''}
            ${stop.pickup_name ? `<p><strong>🏢 Pickup Name:</strong> ${stop.pickup_name}</p>` : ''}
            ${stop.pickup_close_time ? `<p><strong>⏰ Close Time:</strong> ${stop.pickup_close_time}</p>` : ''}
            ${stop.po_number ? `<p><strong>📋 PO Number:</strong> ${stop.po_number}</p>` : ''}
            ${stop.delivery_name ? `<p><strong>👤 Delivery Name:</strong> ${stop.delivery_name}</p>` : ''}
            ${stop.note ? `<p><strong>📝 Note:</strong> ${stop.note}</p>` : ''}
            <p><strong>📦 For Delivery To:</strong> ${stop.delivery_address}</p>
            <p><strong>📅 Delivery Date:</strong> ${stop.delivery_date}</p>
            <p><strong>👥 Customer:</strong> ${stop.user_name}</p>
            <p><strong>🔢 Request #:</strong> ${stop.request_id}</p>
          </div>
        `;
      } else if (stop.stop_type === 'delivery') {
        routeContent += `
          <div style="background: #e8f5e8; padding: 15px; margin: 10px 0; border-left: 4px solid #28a745; border-radius: 4px;">
            <h3>🚚 STEP ${stepNumber}: DELIVERY</h3>
            <p><strong>Delivery Address:</strong> ${stop.delivery_address}</p>
            <p><strong>Delivery Date:</strong> ${stop.delivery_date}</p>
            ${stop.delivery_time ? `<p><strong>Delivery Time:</strong> ${stop.delivery_time}</p>` : ''}
            <p><strong>Customer:</strong> ${stop.user_name}</p>
            <p><strong>Request ID:</strong> #${stop.request_id}</p>
          </div>
        `;
      }
      stepNumber++;
    }

    // Add end point
    routeContent += `
      <div style="background: #ffebee; padding: 15px; margin: 10px 0; border-left: 4px solid #dc3545; border-radius: 4px;">
        <h3>🏁 END: 3091 Jarrow Ave, L4X 2C6, Canada</h3>
        <p>Return to base location to complete your route</p>
      </div>
    `;

    routeContent += `
      <hr>
      <div style="background: #fff3cd; padding: 15px; margin: 20px 0; border-left: 4px solid #ffc107; border-radius: 4px;">
        <h3>📋 Instructions:</h3>
        <ul>
          <li>Start and end your route at the base location</li>
          <li>Follow the steps in order</li>
          <li>Complete pickups and deliveries in the optimized order shown</li>
          <li>Mark pickups as complete in the system after collection</li>
          <li>Deliver packages as soon as all required pickups are completed</li>
          <li>Call customer if you have any issues</li>
        </ul>
      </div>
    `;

    res.json({ 
      success: true, 
      content: routeContent,
      steps: stepNumber - 1,
      readyForDelivery: readyForDelivery.length
    });
  } catch (err) {
    console.error("Route content error:", err);
    res.status(500).json({ error: "Error generating route content." });
  }
});

// View all requests (permission rules handled in EJS)
app.get("/requests", requireAuth, async (req, res) => {
  const me = await getUserById(req.session.userId);
  
  let requests;
  if (process.env.MONGODB_URI || MONGODB_URI) {
    // MongoDB version
    requests = me.role === "driver" ? await MongoDBFunctions.getActiveRequests() : await MongoDBFunctions.getAllRequests();
  } else {
    // SQLite version
    requests = me.role === "driver" ? await getActiveRequests() : await getAllRequests();
  }
  
  // Get pickup details and delivery attachments for each request
  const requestsWithPickups = await Promise.all(requests.map(async (request) => {
    let pickups, deliveryAttachments;
    
    if (process.env.MONGODB_URI || MONGODB_URI) {
      // MongoDB version
      pickups = await MongoDBFunctions.getPickupsByRequestId(request.id);
      deliveryAttachments = await MongoDBFunctions.getDeliveryAttachments(request.id);
      console.log(`DEBUG: Request ${request.id} has ${pickups.length} pickups:`, pickups.map(p => ({ id: p.id, address: p.pickup_address })));
    } else {
      // SQLite version
      pickups = await new Promise((resolve, reject) => {
        db.all(`SELECT * FROM pickups WHERE request_id = ?`, [request.id], (err, rows) =>
          err ? reject(err) : resolve(rows)
        );
      });
      deliveryAttachments = await getDeliveryAttachments(request.id);
      console.log(`DEBUG: Request ${request.id} has ${pickups.length} pickups:`, pickups.map(p => ({ id: p.id, address: p.pickup_address })));
    }
    
    return { ...request, pickups, deliveryAttachments };
  }));
  
  res.render("requests_all", { me, requests: requestsWithPickups });
});

// Driver optimized route view
app.get("/driver/route", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "driver") {
      return res.status(403).send("Only drivers can access the route optimization.");
    }

    // Get all active requests with pickups
    let requests;
    if (process.env.MONGODB_URI) {
      const MongoDBFunctions = (await import('./mongodb-functions.js')).default;
      requests = await MongoDBFunctions.getActiveRequests();
    } else {
      requests = await getActiveRequests();
    }

    const requestsWithPickups = await Promise.all(requests.map(async (request) => {
      let pickups;
      if (process.env.MONGODB_URI) {
        const MongoDBFunctions = (await import('./mongodb-functions.js')).default;
        pickups = await MongoDBFunctions.getPickupsByRequestId(request._id || request.id);
      } else {
        pickups = await new Promise((resolve, reject) => {
          db.all(`SELECT * FROM pickups WHERE request_id = ?`, [request.id], (err, rows) =>
            err ? reject(err) : resolve(rows)
          );
        });
      }
      return { ...request, pickups };
    }));

    console.log(`🗺️ Driver route: Found ${requests.length} active requests`);
    console.log(`🗺️ Driver route: Requests with pickups:`, requestsWithPickups.map(r => ({
      id: r._id || r.id,
      status: r.status,
      delivery_date: r.delivery_date,
      delivery_completed: r.delivery_completed,
      pickup_count: r.pickups.length
    })));

    // Get today's date for filtering
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format
    console.log(`🗺️ Driver route: Today's date: ${today}`);

    // Filter for today's and past pickups/deliveries only (exclude future dates)
    const allPickups = [];
    const allDeliveries = [];

    requestsWithPickups.forEach(request => {
      // Use consistent ID field (MongoDB uses _id, SQLite uses id)
      const requestId = request._id || request.id;
      
      console.log(`🗺️ DEBUG: Request ${requestId} - Status: ${request.status}, Delivery Date: ${request.delivery_date}, Today: ${today}, Date Check: ${request.delivery_date <= today}`);
      
      // Only include requests that are ACTIVE and not delivery completed
      // Include all dates to avoid timezone/date comparison issues
      if (request.status === 'ACTIVE' && !request.delivery_completed) {

        // Add pending pickups (exclude completed ones)
        request.pickups.forEach(pickup => {
          if (!pickup.completed) {
            console.log(`🗺️ DEBUG: Adding pickup for request ${requestId}: ${pickup.address || pickup.pickup_address}`);
            allPickups.push({
              ...pickup,
              request_id: requestId,
              delivery_address: request.delivery_address,
              delivery_date: request.delivery_date,
              delivery_time: request.delivery_time,
              user_name: request.user_name,
              // Map MongoDB field names to expected field names
              pickup_address: pickup.address || pickup.pickup_address,
              pickup_close_time: pickup.pickup_close_time,
              pickup_postal_code: pickup.pickup_postal_code
            });
          }
        });

        // Add delivery location (exclude if delivery is already completed)
        if (!request.delivery_completed) {
          console.log(`🗺️ DEBUG: Adding delivery for request ${requestId}: ${request.delivery_address}`);
          allDeliveries.push({
            request_id: requestId,
            delivery_address: request.delivery_address,
            delivery_date: request.delivery_date,
            delivery_time: request.delivery_time,
            user_name: request.user_name,
            pickup_count: request.pickups.length,
            completed_pickups: request.pickups.filter(p => p.completed).length
          });
        }
      }
    });

    console.log(`🗺️ Driver route: Filtered pickups: ${allPickups.length}`);
    console.log(`🗺️ Driver route: Filtered deliveries: ${allDeliveries.length}`);

    // Geocode all addresses for comprehensive optimization
    const geocodedPickups = await Promise.all(allPickups.map(async (pickup) => {
      try {
        const geocoded = await geocodeAddress(pickup.pickup_address);
        return {
          ...pickup,
          coordinates: geocoded,
          stop_type: 'pickup'
        };
      } catch (error) {
        console.log(`Geocoding failed for pickup ${pickup.pickup_address}, using default coordinates`);
        return {
          ...pickup,
          coordinates: { lat: 43.6532, lng: -79.3832 }, // Default Toronto coordinates
          stop_type: 'pickup'
        };
      }
    }));

    const geocodedDeliveries = await Promise.all(allDeliveries.map(async (delivery) => {
      try {
        const geocoded = await geocodeAddress(delivery.delivery_address);
        return {
          ...delivery,
          coordinates: geocoded,
          stop_type: 'delivery'
        };
      } catch (error) {
        console.log(`Geocoding failed for delivery ${delivery.delivery_address}, using default coordinates`);
        return {
          ...delivery,
          coordinates: { lat: 43.6532, lng: -79.3832 }, // Default Toronto coordinates
          stop_type: 'delivery'
        };
      }
    }));

    // Combine all stops for comprehensive route optimization
    const allStops = [...geocodedPickups, ...geocodedDeliveries];

    // Intelligent route optimization: Interleave pickups and deliveries for efficiency
    // This creates routes like: Base -> Pickup1 -> Pickup2 -> Delivery1 -> Pickup3 -> Delivery2, etc.
    const sortedStops = optimizeInterleavedRoute(allStops);

    // Create comprehensive optimized route with all stops
    let optimizedRoute = null;
    if (sortedStops.length > 1) {
      const waypoints = sortedStops.map(stop => 
        stop.stop_type === 'pickup' ? stop.pickup_address : stop.delivery_address
      );

      try {
        optimizedRoute = await optimizeRoute(waypoints);
        console.log(`🗺️ Route optimization successful with ${waypoints.length} waypoints`);
      } catch (error) {
        console.log(`🗺️ Route optimization failed, using default order: ${error.message}`);
        // Use the sorted stops as fallback
        optimizedRoute = { waypoints: waypoints };
      }
    }

    // Separate collections for backward compatibility with template
    const sortedPickups = geocodedPickups.sort((a, b) => {
      if (a.pickup_close_time && b.pickup_close_time) {
        const timeA = new Date(`2000-01-01 ${a.pickup_close_time}`);
        const timeB = new Date(`2000-01-01 ${b.pickup_close_time}`);
        return timeA - timeB;
      }
      return new Date(a.delivery_date) - new Date(b.delivery_date);
    });

    const readyForDelivery = geocodedDeliveries;

    res.render("driver_route_simple", { 
      me, 
      pickups: sortedPickups,
      readyForDelivery: geocodedDeliveries,
      allStops: sortedStops,  // Add comprehensive stops list
      optimizedRoute,
      googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || ''
    });
  } catch (err) {
    console.error("Driver route error:", err);
    res.status(500).send("Error loading driver route optimization.");
  }
});

// API endpoint for real-time route data
app.get("/api/driver/route-data", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "driver") {
      return res.status(403).json({ error: "Only drivers can access route data." });
    }

    // Get all active requests with pickups
    let requests;
    if (process.env.MONGODB_URI || MONGODB_URI) {
      requests = await MongoDBFunctions.getActiveRequests();
    } else {
      requests = await getActiveRequests();
    }
    
    const requestsWithPickups = await Promise.all(requests.map(async (request) => {
      let pickups;
      if (process.env.MONGODB_URI || MONGODB_URI) {
        pickups = await MongoDBFunctions.getPickupsByRequestId(request._id || request.id);
      } else {
        pickups = await new Promise((resolve, reject) => {
          db.all(`SELECT * FROM pickups WHERE request_id = ?`, [request.id], (err, rows) =>
            err ? reject(err) : resolve(rows)
          );
        });
      }
      return { ...request, pickups };
    }));

    // Filter for today's active requests
    const today = new Date().toISOString().split('T')[0];
    const allPickups = [];
    const allDeliveries = [];

    requestsWithPickups.forEach(request => {
      const requestId = request._id || request.id;
      
      // Only include requests that are ACTIVE and not delivery completed
      if (request.status === 'ACTIVE' && !request.delivery_completed) {
        // Add pending pickups (exclude completed ones)
        request.pickups.forEach(pickup => {
          if (!pickup.completed) {
            allPickups.push({
              ...pickup,
              request_id: requestId,
              delivery_address: request.delivery_address,
              delivery_date: request.delivery_date,
              delivery_time: request.delivery_time,
              user_name: request.user_name,
              pickup_address: pickup.address || pickup.pickup_address,
              pickup_close_time: pickup.pickup_close_time,
              pickup_postal_code: pickup.pickup_postal_code
            });
          }
        });

        // Add delivery location
        if (!request.delivery_completed) {
          allDeliveries.push({
            request_id: requestId,
            delivery_address: request.delivery_address,
            delivery_date: request.delivery_date,
            delivery_time: request.delivery_time,
            user_name: request.user_name,
            pickup_count: request.pickups.length,
            completed_pickups: request.pickups.filter(p => p.completed).length
          });
        }
      }
    });

    const readyForDelivery = allDeliveries;

    // Geocode all addresses for optimization
    const geocodedPickups = await Promise.all(allPickups.map(async (pickup) => {
      try {
        const geocoded = await geocodeAddress(pickup.pickup_address);
        return {
          ...pickup,
          coordinates: geocoded,
          stop_type: 'pickup'
        };
      } catch (error) {
        return {
          ...pickup,
          coordinates: { lat: 43.6532, lng: -79.3832 },
          stop_type: 'pickup'
        };
      }
    }));

    const geocodedDeliveries = await Promise.all(readyForDelivery.map(async (delivery) => {
      try {
        const geocoded = await geocodeAddress(delivery.delivery_address);
        return {
          ...delivery,
          coordinates: geocoded,
          stop_type: 'delivery'
        };
      } catch (error) {
        return {
          ...delivery,
          coordinates: { lat: 43.6532, lng: -79.3832 },
          stop_type: 'delivery'
        };
      }
    }));

    // Combine all stops for comprehensive route optimization
    const allStops = [...geocodedPickups, ...geocodedDeliveries];
    const sortedStops = optimizeInterleavedRoute(allStops);

    // Create optimized route with all stops
    let optimizedRoute = null;
    if (sortedStops.length > 1) {
      const waypoints = sortedStops.map(stop => 
        stop.stop_type === 'pickup' ? stop.pickup_address : stop.delivery_address
      );
      try {
        optimizedRoute = await optimizeRoute(waypoints);
      } catch (error) {
        console.log(`Route optimization failed: ${error.message}`);
      }
    }

    res.json({
      pickups: geocodedPickups,
      readyForDelivery: geocodedDeliveries,
      allStops: sortedStops,
      optimizedRoute: optimizedRoute ? {
        distance: optimizedRoute.legs.reduce((total, leg) => total + leg.distance.value, 0),
        duration: optimizedRoute.legs.reduce((total, leg) => total + leg.duration.value, 0),
        waypointOrder: optimizedRoute.waypoint_order || []
      } : null
    });
  } catch (err) {
    console.error("Route data API error:", err);
    res.status(500).json({ error: "Error loading route data." });
  }
});

// Driver email report endpoint
app.post("/driver/email-report", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "driver") {
      return res.status(403).json({ error: "Only drivers can generate email reports." });
    }

    // Get all active requests with pickups
    const requests = await getActiveRequests();
    const requestsWithPickups = await Promise.all(requests.map(async (request) => {
      const pickups = await new Promise((resolve, reject) => {
        db.all(`SELECT * FROM pickups WHERE request_id = ?`, [request.id], (err, rows) =>
          err ? reject(err) : resolve(rows)
        );
      });
      return { ...request, pickups };
    }));

    // Group pickups by delivery location
    const deliveryGroups = new Map();
    
    requestsWithPickups.forEach(request => {
      if (request.status === 'ACTIVE' && !request.delivery_completed) {
        const key = request.delivery_address;
        if (!deliveryGroups.has(key)) {
          deliveryGroups.set(key, {
            delivery_address: request.delivery_address,
            delivery_date: request.delivery_date,
            delivery_time: request.delivery_time,
            request_id: request.id,
            user_name: request.user_name,
            pickups: []
          });
        }
        deliveryGroups.get(key).pickups.push(...request.pickups);
      }
    });

    // Generate step-by-step route guide
    let emailContent = `
      <h2>🗺️ Driver Route Guide - Step by Step</h2>
      <p><strong>Driver:</strong> ${me.display_name}</p>
      <p><strong>Date:</strong> ${new Date().toLocaleString()}</p>
      
      <div style="background: #e8f4fd; padding: 15px; margin: 15px 0; border: 2px solid #3498db; border-radius: 8px; text-align: center;">
        <h3>🏠 Base Location</h3>
        <p><strong>3091 Jarrow Ave, L4X 2C6, Canada</strong></p>
        <p>Start and end your route at this location</p>
      </div>
      
      <p><strong>Instructions:</strong> Follow this optimized route step by step. You can deliver packages as soon as all required pickups are completed. Start and end at the base location.</p>
      <hr>
    `;

    // Get all pending pickups sorted by close time and delivery date
    const allPendingPickups = [];
    for (const [deliveryAddress, group] of deliveryGroups) {
      const pendingPickups = group.pickups.filter(p => !p.completed);
      pendingPickups.forEach(pickup => {
        allPendingPickups.push({
          ...pickup,
          delivery_address: group.delivery_address,
          delivery_date: group.delivery_date,
          delivery_time: group.delivery_time,
          request_id: group.request_id,
          user_name: group.user_name
        });
      });
    }

    // Sort pickups by postal code proximity to base, then close time, then delivery date
    allPendingPickups.sort((a, b) => {
      // First sort by postal code proximity to base (L4X 2C6)
      const basePostal = "L4X 2C6";
      const aPostal = a.pickup_postal_code || "";
      const bPostal = b.pickup_postal_code || "";
      
      // If both have postal codes, sort by postal code similarity to base
      if (aPostal && bPostal) {
        const aSimilarity = calculatePostalCodeSimilarity(aPostal, basePostal);
        const bSimilarity = calculatePostalCodeSimilarity(bPostal, basePostal);
        if (aSimilarity !== bSimilarity) {
          return bSimilarity - aSimilarity; // Higher similarity first
        }
      }
      
      // Then by close time
      if (a.pickup_close_time && b.pickup_close_time) {
        const timeA = new Date(`2000-01-01 ${a.pickup_close_time}`);
        const timeB = new Date(`2000-01-01 ${b.pickup_close_time}`);
        return timeA - timeB;
      }
      
      // Finally by delivery date
      return new Date(a.delivery_date) - new Date(b.delivery_date);
    });

    // Add start point
    emailContent += `
      <div style="background: #e3f2fd; padding: 15px; margin: 10px 0; border-left: 4px solid #007bff; border-radius: 4px;">
        <h3>🚀 START: 3091 Jarrow Ave, L4X 2C6, Canada</h3>
        <p>Begin your route from the base location</p>
      </div>
    `;

    // Generate step-by-step instructions
    let stepNumber = 1;
    for (const pickup of allPendingPickups) {
      emailContent += `
        <div style="background: #f8f9fa; padding: 15px; margin: 10px 0; border-left: 4px solid #007bff; border-radius: 4px;">
          <h3>📍 STEP ${stepNumber}: PICKUP</h3>
          <p><strong>Pickup Address:</strong> ${pickup.pickup_address}</p>
          ${pickup.pickup_postal_code ? `<p><strong>📮 Postal Code:</strong> ${pickup.pickup_postal_code}</p>` : ''}
          ${pickup.pickup_close_time ? `<p><strong>⏰ Close Time:</strong> ${pickup.pickup_close_time}</p>` : ''}
          ${pickup.po_number ? `<p><strong>📋 PO Number:</strong> ${pickup.po_number}</p>` : ''}
          ${pickup.delivery_name ? `<p><strong>👤 Delivery Name:</strong> ${pickup.delivery_name}</p>` : ''}
          ${pickup.note ? `<p><strong>📝 Note:</strong> ${pickup.note}</p>` : ''}
          <p><strong>📦 For Delivery To:</strong> ${pickup.delivery_address}</p>
          <p><strong>📅 Delivery Date:</strong> ${pickup.delivery_date}</p>
          <p><strong>👥 Customer:</strong> ${pickup.user_name}</p>
          <p><strong>🔢 Request #:</strong> ${pickup.request_id}</p>
        </div>
      `;
      stepNumber++;
    }

    // Add delivery steps for completed pickups
    const readyForDelivery = Array.from(deliveryGroups.values()).filter(
      group => group.pickups.filter(p => p.completed).length === group.pickups.length && group.pickups.length > 0
    );

    if (readyForDelivery.length > 0) {
      emailContent += `<h2>🚚 DELIVERY STEPS</h2>`;
      for (const delivery of readyForDelivery) {
        emailContent += `
          <div style="background: #d4edda; padding: 15px; margin: 10px 0; border-left: 4px solid #28a745; border-radius: 4px;">
            <h3>📍 STEP ${stepNumber}: DELIVERY</h3>
            <p><strong>Delivery Address:</strong> ${delivery.delivery_address}</p>
            <p><strong>📅 Delivery Date:</strong> ${delivery.delivery_date}</p>
            ${delivery.delivery_time ? `<p><strong>⏰ Delivery Time:</strong> ${delivery.delivery_time}</p>` : ''}
            <p><strong>👥 Customer:</strong> ${delivery.user_name}</p>
            <p><strong>🔢 Request #:</strong> ${delivery.request_id}</p>
            <p><strong>✅ Status:</strong> All pickups completed - Ready for delivery</p>
          </div>
        `;
        stepNumber++;
      }
    }

    // Add end point
    emailContent += `
      <div style="background: #ffebee; padding: 15px; margin: 10px 0; border-left: 4px solid #dc3545; border-radius: 4px;">
        <h3>🏁 END: 3091 Jarrow Ave, L4X 2C6, Canada</h3>
        <p>Return to base location to complete your route</p>
      </div>
    `;

    emailContent += `
      <hr>
      <div style="background: #fff3cd; padding: 15px; margin: 20px 0; border-left: 4px solid #ffc107; border-radius: 4px;">
        <h3>📋 Instructions:</h3>
        <ul>
          <li>Start and end your route at the base location</li>
          <li>Follow the steps in order</li>
          <li>Complete pickups and deliveries in the optimized order shown</li>
          <li>Mark pickups as complete in the system after collection</li>
          <li>Deliver packages as soon as all required pickups are completed</li>
          <li>Call customer if you have any issues</li>
        </ul>
      </div>
    `;

    // Email functionality removed

    res.json({ 
      success: true, 
      message: "Step-by-step route guide sent to your email address.",
      steps: stepNumber - 1
    });
  } catch (err) {
    console.error("Email report error:", err);
    res.status(500).json({ error: "Error generating email report." });
  }
});

// Route management for manual optimization
app.get("/driver/routes/manage", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "driver") {
      return res.status(403).send("Only drivers can access route management.");
    }

    // Get all active requests with pickups
    const requests = await getActiveRequests();
    const requestsWithPickups = await Promise.all(requests.map(async (request) => {
      const pickups = await new Promise((resolve, reject) => {
        db.all(`SELECT * FROM pickups WHERE request_id = ?`, [request.id], (err, rows) =>
          err ? reject(err) : resolve(rows)
        );
      });
      return { ...request, pickups };
    }));

    // Get all pending pickups
    const allPickups = [];
    requestsWithPickups.forEach(request => {
      if (request.status === 'ACTIVE' && !request.delivery_completed) {
        request.pickups.forEach(pickup => {
          if (!pickup.completed) {
            allPickups.push({
              ...pickup,
              request_id: request.id,
              delivery_address: request.delivery_address,
              delivery_date: request.delivery_date,
              delivery_time: request.delivery_time,
              user_name: request.user_name
            });
          }
        });
      }
    });

    res.render("route_management", { 
      me, 
      pickups: allPickups,
      googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || ''
    });
  } catch (err) {
    console.error("Route management error:", err);
    res.status(500).send("Error loading route management.");
  }
});

// Update pickup order
app.post("/driver/routes/update-order", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "driver") {
      return res.status(403).json({ error: "Only drivers can update route order." });
    }

    const { pickupIds } = req.body;
    
    if (!Array.isArray(pickupIds)) {
      return res.status(400).json({ error: "Invalid pickup IDs format." });
    }

    // Update pickup order in database
    for (let i = 0; i < pickupIds.length; i++) {
      await new Promise((resolve, reject) => {
        db.run(
          `UPDATE pickups SET route_order = ? WHERE id = ?`,
          [i + 1, pickupIds[i]],
          function(err) {
            if (err) return reject(err);
            resolve();
          }
        );
      });
    }

    res.json({ success: true, message: "Route order updated successfully." });
  } catch (err) {
    console.error("Update route order error:", err);
    res.status(500).json({ error: "Error updating route order." });
  }
});

// Delete request (admin can delete any, manager can delete active only)
app.delete("/admin/request/:id/delete", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin" && me.role !== "manager") {
      return res.status(403).json({ error: "Only admins and managers can delete requests." });
    }

    const requestId = req.params.id;
    console.log(`🗑️ Delete request attempt for ID: ${requestId}`);
    console.log(`🔍 Delete Request ID type: ${typeof requestId}, value: ${requestId}`);
    
    // Get request details before deletion using MongoDB
    let request = null;
    if (process.env.MONGODB_URI) {
      const MongoDBFunctions = (await import('./mongodb-functions.js')).default;
      console.log(`🔍 Looking up request ${requestId} in MongoDB...`);
      console.log(`🔍 Request ID type: ${typeof requestId}, value: ${requestId}`);
      
      try {
        request = await MongoDBFunctions.getRequestById(requestId);
        console.log(`📋 Request found:`, request ? 'YES' : 'NO');
        if (request) {
          console.log(`📋 Request details:`, { id: request.id, _id: request._id, status: request.status });
        }
      } catch (error) {
        console.error(`❌ Error looking up request ${requestId}:`, error.message);
        // Try to find the request with a different approach
        const { getCollection } = await import('./mongodb.js');
        const { COLLECTIONS } = await import('./mongodb-schema.js');
        const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
        
        // Try to find by string ID first
        const stringQuery = await requestsCollection.findOne({ id: requestId });
        if (stringQuery) {
          request = stringQuery;
          console.log(`📋 Found request by string ID:`, request);
        } else {
          // Try to find by _id as string
          const stringIdQuery = await requestsCollection.findOne({ _id: requestId });
          if (stringIdQuery) {
            request = stringIdQuery;
            console.log(`📋 Found request by _id string:`, request);
          }
        }
      }
    } else {
      // Fallback to SQLite
      request = await new Promise((resolve, reject) => {
        db.get(`SELECT r.*, u.display_name as user_name, u.email as user_email
                FROM requests r 
                JOIN users u ON r.user_id = u.id 
                WHERE r.id = ?`, [requestId], (err, row) => 
          err ? reject(err) : resolve(row)
        );
      });
    }

    if (!request) {
      return res.status(404).json({ error: "Request not found." });
    }

    // Managers can only delete active requests
    if (me.role === "manager" && request.status !== "ACTIVE") {
      return res.status(403).json({ error: "Managers can only delete active requests." });
    }

    // Delete the request and all associated data (including GridFS attachments)
    let success = false;
    // Check if MongoDB is available (either via env var or hardcoded URI)
    const { MONGODB_URI } = await import('./mongodb.js');
    if (process.env.MONGODB_URI || MONGODB_URI) {
      console.log('🔍 Using MongoDB for deleteRequest');
      const MongoDBFunctions = (await import('./mongodb-functions.js')).default;
      success = await MongoDBFunctions.deleteRequest(requestId);
    } else {
      console.log('🔍 Using SQLite for deleteRequest');
      success = await deleteRequest(requestId);
    }
    
    if (!success) {
      return res.status(404).json({ error: "Request not found or could not be deleted." });
    }

    console.log(`🗑️ Request ${requestId} deleted by ${me.role} ${me.display_name || me.username}`);

    console.log(`✅ Sending success response for delete request ${requestId}`);
    res.json({ 
      success: true, 
      message: "Request and all attachments deleted successfully.",
      requestId: requestId
    });
  } catch (err) {
    console.error("Delete request error:", err);
    res.status(500).json({ error: "Error deleting request." });
  }
});

// Cancel request (admin: any, manager: any, user: own only)
app.post("/request/:id/cancel", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    const requestId = req.params.id;
    
    console.log(`🚫 Cancel request attempt for ID: ${requestId} by ${me.role} ${me.display_name || me.username}`);
    console.log(`🔍 Request ID type: ${typeof requestId}, value: ${requestId}`);

    let ok = false;
    // Check if MongoDB is available (either via env var or hardcoded URI)
    const { MONGODB_URI } = await import('./mongodb.js');
    if (process.env.MONGODB_URI || MONGODB_URI) {
      console.log('🔍 Using MongoDB for cancelRequest');
      // Use MongoDB functions
      const MongoDBFunctions = (await import('./mongodb-functions.js')).default;
      
      if (me.role === "manager" || me.role === "admin") {
        // Managers and admins can cancel any request
        ok = await MongoDBFunctions.cancelRequestAny(requestId);
      } else if (me.role === "user" || me.role === "creator") {
        // For users/creators, we need to check if they own the request first
        const request = await MongoDBFunctions.getRequestById(requestId);
        console.log(`🔍 Checking ownership: request.user_id=${request?.user_id}, me.id=${me.id}`);
        if (request && request.user_id.toString() === me.id.toString()) {
          console.log(`✅ Ownership verified, proceeding with cancel`);
          ok = await MongoDBFunctions.cancelRequest(requestId);
        } else {
          console.log(`❌ Ownership check failed or request not found`);
        }
      } else {
        return res.status(403).send("Drivers cannot cancel requests.");
      }
    } else {
      console.log('🔍 Using SQLite for cancelRequest');
      // Fallback to SQLite functions
      if (me.role === "manager" || me.role === "admin") {
        ok = await cancelRequestAny(requestId);
      } else if (me.role === "user" || me.role === "creator") {
        ok = await cancelRequest(requestId, me.id);
      } else {
        return res.status(403).send("Drivers cannot cancel requests.");
      }
    }
    
    if (!ok) {
      console.log(`❌ Cancel failed for request ${requestId}`);
      return res.status(403).send("Not allowed or not found.");
    }

    console.log(`✅ Request ${requestId} cancelled successfully by ${me.role}`);

    console.log(`✅ Sending success response for cancel request ${requestId}`);
    res.json({ 
      success: true, 
      message: `Request #${requestId} has been canceled successfully.`,
      requestId: requestId
    });
  } catch (err) {
    console.error("Cancel error:", err);
    res.status(500).json({ error: "Error canceling request." });
  }
});

// Mark pickup as complete (driver only) with optional attachment
app.post("/pickup/:id/complete", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "driver") {
      return res.status(403).json({ success: false, message: "Only drivers can mark pickups as complete." });
    }

    const pickupId = req.params.id;
    
    let success;
    if (process.env.MONGODB_URI || MONGODB_URI) {
      success = await MongoDBFunctions.markPickupComplete(pickupId, null, null);
    } else {
      success = await markPickupComplete(pickupId, null, null);
    }
    
    if (!success) {
      return res.status(404).json({ success: false, message: "Pickup not found." });
    }

    // Get pickup details for email
    let pickup;
    if (process.env.MONGODB_URI || MONGODB_URI) {
      // MongoDB: Get pickup with request and user details
      const { getCollection } = await import('./mongodb.js');
      const { COLLECTIONS } = await import('./mongodb-schema.js');
      const pickupsCollection = await getCollection(COLLECTIONS.PICKUPS);
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const usersCollection = await getCollection(COLLECTIONS.USERS);
      
      pickup = await pickupsCollection.findOne({ _id: new ObjectId(pickupId) });
      if (pickup) {
        const request = await requestsCollection.findOne({ _id: pickup.request_id });
        const user = await usersCollection.findOne({ _id: request.user_id });
        
        pickup.request_id = request._id;
        pickup.delivery_address = request.delivery_address;
        pickup.delivery_date = request.delivery_date;
        pickup.user_name = user.display_name || user.username;
        pickup.user_email = user.email;
      }
    } else {
      // SQLite: Get pickup details
      pickup = await new Promise((resolve, reject) => {
        db.get(`SELECT p.*, r.id as request_id, r.delivery_address, r.delivery_date, u.display_name as user_name, u.email as user_email
                FROM pickups p 
                JOIN requests r ON p.request_id = r.id 
                JOIN users u ON r.user_id = u.id 
                WHERE p.id = ?`, [pickupId], (err, row) => 
          err ? reject(err) : resolve(row)
        );
      });
    }

    if (pickup) {
      const html = `
        <h2>Pickup Completed - Request #${pickup.request_id}</h2>
        <p><b>Driver:</b> ${me.display_name}</p>
        <p><b>Pickup Address:</b> ${pickup.pickup_address}</p>
        <p><b>Completed At:</b> ${new Date().toLocaleString()}</p>
        <p><b>Note:</b> ${pickup.note || "-"}</p>
        <p><b>Request Creator:</b> ${pickup.user_name}</p>
        <p><b>Delivery Address:</b> ${pickup.delivery_address}</p>
        <p><b>Delivery Date:</b> ${pickup.delivery_date}</p>
        ${req.file ? `<p><b>Attachment:</b> ${req.file.originalname} (attached to this email)</p>` : ''}
      `;

      // Include attachment if uploaded
      const attachments = req.file ? [{ 
        filename: req.file.originalname || "completion_attachment", 
        fileId: req.file.gridfsFileId 
      }] : [];

      // Email functionality removed
    }

    res.json({ success: true, message: "Pickup marked as complete." });
  } catch (err) {
    console.error("Mark pickup complete error:", err);
    res.status(500).json({ success: false, message: "Error marking pickup as complete." });
  }
});

// Mark delivery as complete (driver, manager, admin) with optional attachment
app.post("/request/:id/delivery-complete", requireAuth, (req, res, next) => {

  upload.any()(req, res, (err) => {
    if (err) {
      console.error('DEBUG: Multer error in delivery complete:', err);
      return res.status(500).json({ success: false, message: `File upload error: ${err.message}` });
    }
    next();
  });
}, async (req, res) => {
  try {

    console.log('DEBUG: Files received:', req.files ? req.files.map(f => ({ filename: f.filename, originalname: f.originalname, fieldname: f.fieldname })) : 'No files');
    
    const me = await getUserById(req.session.userId);
    if (me.role !== "driver" && me.role !== "manager" && me.role !== "admin") {
      return res.status(403).json({ success: false, message: "Only drivers, managers, and admins can mark deliveries as complete." });
    }

    const requestId = req.params.id;
    
    // Handle delivery attachments if provided
    let deliveryAttachments = [];
    if (req.files && req.files.length > 0) {

      for (const file of req.files) {
        if (file.fieldname === 'delivery_attachments') {

          deliveryAttachments.push({
            fileId: file.fileId,
            attachment_name: file.originalname,
            attachment_path: file.fileId, // Store fileId as path for GridFS
            size: file.size,
            mimetype: file.mimetype
          });
        }
      }
    }

    let success;
    if (process.env.MONGODB_URI || MONGODB_URI) {
      // MongoDB: Mark delivery complete and save attachments
      const { getCollection } = await import('./mongodb.js');
      const { COLLECTIONS } = await import('./mongodb-schema.js');
      const { ObjectId } = await import('mongodb');
      
      const requestsCollection = await getCollection(COLLECTIONS.REQUESTS);
      const deliveryAttachmentsCollection = await getCollection(COLLECTIONS.DELIVERY_ATTACHMENTS);
      
      // Update request to mark delivery as complete
      const updateResult = await requestsCollection.updateOne(
        { _id: new ObjectId(requestId) },
        { 
          $set: { 
            delivery_completed: true,
            delivery_completed_at: new Date(),
            delivery_completed_by: me.id
          }
        }
      );
      
      if (updateResult.modifiedCount === 0) {
        return res.status(404).json({ success: false, message: "Request not found." });
      }
      
      // Save delivery attachments if any
      if (deliveryAttachments.length > 0) {
        const attachmentDocs = deliveryAttachments.map(attachment => ({
          request_id: new ObjectId(requestId),
          attachment_name: attachment.attachment_name,
          attachment_path: attachment.fileId,
          fileId: attachment.fileId,
          size: attachment.size,
          mimetype: attachment.mimetype,
          uploaded_at: new Date(),
          uploaded_by: me.id
        }));
        
        await deliveryAttachmentsCollection.insertMany(attachmentDocs);

      }
      
      success = true;
    } else {
      // SQLite: Use existing function
      const attachmentPaths = deliveryAttachments.map(a => a.fileId);
      const attachmentNames = deliveryAttachments.map(a => a.attachment_name);
      success = await markDeliveryComplete(requestId, attachmentPaths, attachmentNames);
      
      if (!success) {
        return res.status(404).json({ success: false, message: "Request not found." });
      }
    }

    res.json({ success: true, message: "Delivery marked as complete." });
  } catch (err) {
    console.error("Mark delivery complete error:", err);
    res.status(500).json({ success: false, message: "Error marking delivery as complete." });
  }
});

// User Management (admins only)
app.get("/admin/users", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).send("Only admins can access user management.");
    }

    let users;
    if (process.env.MONGODB_URI || MONGODB_URI) {
      // Use MongoDB
      users = await MongoDBFunctions.getAllUsers();
    } else {
      // Use SQLite
      users = await new Promise((resolve, reject) => {
        db.all(`SELECT id, username, display_name, email, role FROM users ORDER BY display_name`, [], (err, rows) =>
          err ? reject(err) : resolve(rows)
        );
      });
    }

    res.render("user_management", { me, users });
  } catch (err) {
    console.error("User management error:", err);
    res.status(500).send("Error loading user management.");
  }
});

// Add new user
app.post("/admin/user", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).json({ message: "Only admins can add users." });
    }

    const { username, display_name, email, role, password } = req.body;

    if (!username || !display_name || !role || !password) {
      return res.status(400).json({ message: "Username, display name, role, and password are required." });
    }

    // Prevent creation of admin users (only the system admin should exist)
    if (role === 'admin') {
      return res.status(403).json({ message: "Cannot create admin users. Only the system admin exists." });
    }

    if (process.env.MONGODB_URI || MONGODB_URI) {
      // Use MongoDB
      // Check if username already exists
      const existingUser = await MongoDBFunctions.checkUsernameExists(username.toLowerCase());
      if (existingUser) {
        return res.status(400).json({ message: "Username already exists." });
      }

      // Create user with account details
      const accountDetails = {
        firstName: display_name.split(' ')[0] || '',
        lastName: display_name.split(' ').slice(1).join(' ') || '',
        email: email || '',
        phone: '',
        company: '',
        address: '',
        city: '',
        postalCode: '',
        province: '',
        country: 'Canada'
      };

      await MongoDBFunctions.createUser(username.toLowerCase(), password, role, accountDetails);
    } else {
      // Use SQLite
      // Check if username already exists
      const existingUser = await new Promise((resolve, reject) => {
        db.get(`SELECT id FROM users WHERE username = ?`, [username], (err, row) =>
          err ? reject(err) : resolve(row)
        );
      });

      if (existingUser) {
        return res.status(400).json({ message: "Username already exists." });
      }

      // Hash password
      const hashedPassword = await bcrypt.hash(password, 10);

      // Insert user
      await new Promise((resolve, reject) => {
        db.run(
          `INSERT INTO users (username, password_hash, password_plain, display_name, email, role) VALUES (?, ?, ?, ?, ?, ?)`,
          [username.toLowerCase(), hashedPassword, password, display_name, email || null, role],
          function(err) {
            if (err) return reject(err);
            resolve();
          }
        );
      });
    }

    res.json({ success: true, message: "User added successfully." });
  } catch (err) {
    console.error("Add user error:", err);
    res.status(500).json({ message: "Error adding user." });
  }
});

// Update user
app.put("/admin/user/:id", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).json({ message: "Only admins can update users." });
    }

    const userId = req.params.id;
    const { username, display_name, email, role } = req.body;

    if (process.env.MONGODB_URI || MONGODB_URI) {
      // Use MongoDB
      // Check if trying to edit the admin user
      const userToEdit = await MongoDBFunctions.getUserById(userId);
      if (userToEdit && userToEdit.username === 'admin') {
        return res.status(403).json({ message: "The admin user cannot be edited." });
      }

      if (!username || !display_name || !role) {
        return res.status(400).json({ message: "Username, display name, and role are required." });
      }

      // Prevent editing to admin role (only the system admin should exist)
      if (role === 'admin') {
        return res.status(403).json({ message: "Cannot set admin role. Only the system admin exists." });
      }

      // Check if username already exists (excluding current user)
      const existingUser = await MongoDBFunctions.checkUsernameExists(username.toLowerCase(), userId);
      if (existingUser) {
        return res.status(400).json({ message: "Username already exists." });
      }

      // Update user
      await MongoDBFunctions.updateUser(userId, {
        username: username.toLowerCase(),
        display_name: display_name,
        email: email || '',
        role: role
      });
    } else {
      // Use SQLite
      // Check if trying to edit the admin user
      const userToEdit = await new Promise((resolve, reject) => {
        db.get(`SELECT username FROM users WHERE id = ?`, [userId], (err, row) =>
          err ? reject(err) : resolve(row)
        );
      });

      if (userToEdit && userToEdit.username === 'admin') {
        return res.status(403).json({ message: "The admin user cannot be edited." });
      }

      if (!username || !display_name || !role) {
        return res.status(400).json({ message: "Username, display name, and role are required." });
      }

      // Prevent editing to admin role (only the system admin should exist)
      if (role === 'admin') {
        return res.status(403).json({ message: "Cannot set admin role. Only the system admin exists." });
      }

      // Check if username already exists (excluding current user)
      const existingUser = await new Promise((resolve, reject) => {
        db.get(`SELECT id FROM users WHERE username = ? AND id != ?`, [username, userId], (err, row) =>
          err ? reject(err) : resolve(row)
        );
      });

      if (existingUser) {
        return res.status(400).json({ message: "Username already exists." });
      }

      // Update user
      await new Promise((resolve, reject) => {
        db.run(
          `UPDATE users SET username = ?, display_name = ?, email = ?, role = ? WHERE id = ?`,
          [username.toLowerCase(), display_name, email || null, role, userId],
          function(err) {
            if (err) return reject(err);
            resolve();
          }
        );
      });
    }

    res.json({ success: true, message: "User updated successfully." });
  } catch (err) {
    console.error("Update user error:", err);
    res.status(500).json({ message: "Error updating user." });
  }
});

// Delete user
app.delete("/admin/user/:id", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).json({ message: "Only admins can delete users." });
    }

    const userId = req.params.id;

    if (process.env.MONGODB_URI || MONGODB_URI) {
      // Use MongoDB
      // Check if trying to delete the admin user
      const userToDelete = await MongoDBFunctions.getUserById(userId);
      if (userToDelete && userToDelete.username === 'admin') {
        return res.status(403).json({ message: "The admin user cannot be deleted." });
      }

      // Prevent self-deletion
      if (userId === me._id.toString()) {
        return res.status(400).json({ message: "You cannot delete your own account." });
      }

      // Check if user has any requests (using MongoDB functions)
      const userRequests = await MongoDBFunctions.getRequestsByUserId(userId);
      if (userRequests && userRequests.length > 0) {
        return res.status(400).json({ message: "Cannot delete user with existing requests. Please reassign or delete their requests first." });
      }

      // Delete user
      const deleted = await MongoDBFunctions.deleteUser(userId);
      if (!deleted) {
        return res.status(404).json({ message: "User not found" });
      }
    } else {
      // Use SQLite
      // Check if trying to delete the admin user
      const userToDelete = await new Promise((resolve, reject) => {
        db.get(`SELECT username FROM users WHERE id = ?`, [userId], (err, row) =>
          err ? reject(err) : resolve(row)
        );
      });

      if (userToDelete && userToDelete.username === 'admin') {
        return res.status(403).json({ message: "The admin user cannot be deleted." });
      }

      // Prevent self-deletion
      if (parseInt(userId) === me.id) {
        return res.status(400).json({ message: "You cannot delete your own account." });
      }

      // Check if user has any requests
      const userRequests = await new Promise((resolve, reject) => {
        db.get(`SELECT COUNT(*) as count FROM requests WHERE user_id = ?`, [userId], (err, row) =>
          err ? reject(err) : resolve(row)
        );
      });

      if (userRequests.count > 0) {
        return res.status(400).json({ message: "Cannot delete user with existing requests. Please reassign or delete their requests first." });
      }

      // Delete user
      await new Promise((resolve, reject) => {
        db.run(`DELETE FROM users WHERE id = ?`, [userId], function(err) {
          if (err) return reject(err);
          if (this.changes === 0) {
            return reject(new Error("User not found"));
          }
          resolve();
        });
      });
    }

    res.json({ success: true, message: "User deleted successfully." });
  } catch (err) {
    console.error("Delete user error:", err);
    res.status(500).json({ message: "Error deleting user." });
  }
});

// Change user password
app.put("/admin/user/:id/password", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).json({ message: "Only admins can change passwords." });
    }

    const userId = req.params.id;
    const { password } = req.body;

    if (process.env.MONGODB_URI || MONGODB_URI) {
      // Use MongoDB
      // Check if trying to change admin password
      const userToUpdate = await MongoDBFunctions.getUserById(userId);
      if (userToUpdate && userToUpdate.username === 'admin') {
        return res.status(403).json({ message: "The admin user password cannot be changed." });
      }

      if (!password) {
        return res.status(400).json({ message: "Password is required." });
      }

      // Update password
      const updated = await MongoDBFunctions.updateUserPassword(userId, password);
      if (!updated) {
        return res.status(404).json({ message: "User not found" });
      }
    } else {
      // Use SQLite
      // Check if trying to change admin password
      const userToUpdate = await new Promise((resolve, reject) => {
        db.get(`SELECT username FROM users WHERE id = ?`, [userId], (err, row) =>
          err ? reject(err) : resolve(row)
        );
      });

      if (userToUpdate && userToUpdate.username === 'admin') {
        return res.status(403).json({ message: "The admin user password cannot be changed." });
      }

      if (!password) {
        return res.status(400).json({ message: "Password is required." });
      }

      // Hash password
      const hashedPassword = await bcrypt.hash(password, 10);

      // Update password
      await new Promise((resolve, reject) => {
        db.run(`UPDATE users SET password_hash = ?, password_plain = ? WHERE id = ?`, [hashedPassword, password, userId], function(err) {
          if (err) return reject(err);
          if (this.changes === 0) {
            return reject(new Error("User not found"));
          }
          resolve();
        });
      });
    }

    res.json({ success: true, message: "Password changed successfully." });
  } catch (err) {
    console.error("Change password error:", err);
    res.status(500).json({ message: "Error changing password." });
  }
});

// View user password (for admins - this is a security feature for admin access)
app.get("/admin/user/:id/password", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).json({ message: "Only admins can view passwords." });
    }

    const userId = req.params.id;
    let user;

    if (process.env.MONGODB_URI || MONGODB_URI) {
      // Use MongoDB
      user = await MongoDBFunctions.getUserById(userId);
      
      if (!user) {
        return res.status(404).json({ message: "User not found." });
      }

      res.json({ 
        success: true, 
        password: user.password_plain || "No password stored",
        message: "This is the user's current password."
      });
    } else {
      // Use SQLite
      user = await new Promise((resolve, reject) => {
        db.get(`SELECT username, display_name, password_plain FROM users WHERE id = ?`, [userId], (err, row) =>
          err ? reject(err) : resolve(row)
        );
      });

      if (!user) {
        return res.status(404).json({ message: "User not found." });
      }

      res.json({ 
        success: true, 
        password: user.password_plain || "No password stored",
        message: "This is the user's current password."
      });
    }
  } catch (err) {
    console.error("View password error:", err);
    res.status(500).json({ message: "Error retrieving password." });
  }
});

// Update user email
app.post("/admin/user/:id/email", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).json({ message: "Only admins can update user emails." });
    }

    const userId = req.params.id;
    const { email } = req.body;

    if (!email || !email.includes('@')) {
      return res.status(400).json({ message: "Valid email address is required." });
    }

    await new Promise((resolve, reject) => {
      db.run(`UPDATE users SET email = ? WHERE id = ?`, [email, userId], function(err) {
        if (err) return reject(err);
        resolve();
      });
    });

    res.json({ success: true, message: "Email updated successfully." });
  } catch (err) {
    console.error("Update email error:", err);
    res.status(500).json({ message: "Error updating email." });
  }
});

// Cleanup old completed requests (run daily)
app.post("/admin/cleanup", requireAuth, async (req, res) => {
  try {
    const me = await getUserById(req.session.userId);
    if (me.role !== "admin") {
      return res.status(403).send("Only admins can run cleanup.");
    }

    const deletedCount = await deleteOldCompletedRequests();
    res.json({ success: true, message: `Cleaned up ${deletedCount} old completed requests.` });
  } catch (err) {
    console.error("Cleanup error:", err);
    res.status(500).send("Error during cleanup.");
  }
});

// Schedule daily cleanup (runs at midnight)
setInterval(async () => {
  try {
    await deleteOldCompletedRequests();
    console.log("Daily cleanup completed.");
  } catch (err) {
    console.error("Scheduled cleanup failed:", err);
  }
}, 24 * 60 * 60 * 1000); // 24 hours

const port = Number(process.env.PORT || 3000);
// Global error handler
app.use((err, req, res, next) => {
  performanceMetrics.errors++;
  console.error('Unhandled error:', err);
  
  // Don't leak error details in production
  const isDevelopment = process.env.NODE_ENV === 'development';
  
  res.status(500).json({
    error: 'Internal server error',
    message: isDevelopment ? err.message : 'Something went wrong',
    ...(isDevelopment && { stack: err.stack })
  });
});

// Graceful shutdown handling
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully');
  process.exit(0);
});

// Unhandled promise rejection handler
process.on('unhandledRejection', (reason, promise) => {
  performanceMetrics.errors++;
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Memory cleanup every hour
setInterval(() => {
  // Clear old cache entries
  const now = Date.now();
  for (const [key, value] of geocodeCache.entries()) {
    if (now - value.timestamp > CACHE_EXPIRY) {
      geocodeCache.delete(key);
    }
  }
  
  // Clear old rate limit entries
  for (const [key, value] of requestCounts.entries()) {
    if (now > value.resetTime) {
      requestCounts.delete(key);
    }
  }
  
  // Force garbage collection if available
  if (global.gc) {
    global.gc();
  }
}, 60 * 60 * 1000); // Every hour

// Initialize admin user with new credentials
async function initializeAdmin() {
  try {
    // Check if admin user exists
    const adminUser = await getUserByUsername('admin');
    
    if (!adminUser) {
      // Create admin user if doesn't exist
      const hashedPassword = await bcrypt.hash(getDefaultAdminPassword(), 10);
      db.run(
        `INSERT INTO users (username, display_name, role, password_hash, email) VALUES (?, ?, ?, ?, ?)`,
        ['admin', 'Administrator', 'admin', hashedPassword, 'admin@localhost'],
        function(err) {
          if (err) {
            console.error('Error creating admin user:', err);
          } else {
            console.log('Admin user created with username: admin');
          }
        }
      );
    } else if (hasConfiguredAdminPassword()) {
      // Update existing admin password to the one set in ADMIN_PASSWORD
      const hashedPassword = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
      db.run(
        `UPDATE users SET password_hash = ? WHERE username = 'admin'`,
        [hashedPassword],
        function(err) {
          if (err) {
            console.error('Error updating admin password:', err);
          } else {
            console.log('Admin password updated from ADMIN_PASSWORD');
          }
        }
      );
    }
  } catch (error) {
    console.error('Error initializing admin:', error);
  }
}

// Initialize admin on server start
initializeAdmin();

// Cleanup test data
async function cleanupTestData() {
  try {
    // Remove test pickup address "dbsk"
    db.run(`DELETE FROM pickup_addresses WHERE address LIKE '%dbsk%'`, function(err) {
      if (err) {
        console.error('Error cleaning up test data:', err);
      } else if (this.changes > 0) {
        console.log('Cleaned up test pickup address data');
      }
    });
  } catch (error) {
    console.error('Error in cleanup:', error);
  }
}

// Run cleanup on server start
cleanupTestData();

// Auto-delete old attachments (older than 1 month)
async function cleanupOldAttachments() {
  const oneMonthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  
  try {
    // First, clean up old completed requests and their attachments
    console.log('Starting cleanup of old completed requests...');
    const oldRequests = await getOldCompletedRequests(30);
    
    for (const request of oldRequests) {
      try {
        const result = await deleteRequestAndAttachments(request.id);
        console.log(`Deleted old completed request #${request.id} and ${result.attachmentPaths.length} attachments`);
        
        // Delete the physical attachment files
        for (const attachmentPath of result.attachmentPaths) {
          if (attachmentPath) {
            const fullPath = path.join(__dirname, attachmentPath);
            if (fs.existsSync(fullPath)) {
              fs.unlink(fullPath, (err) => {
                if (!err) {
                  console.log(`Deleted attachment file: ${attachmentPath}`);
                } else {
                  console.error(`Failed to delete attachment file ${attachmentPath}:`, err);
                }
              });
            }
          }
        }
      } catch (error) {
        console.error(`Failed to delete request #${request.id}:`, error);
      }
    }
    
    if (oldRequests.length > 0) {
      console.log(`Cleanup completed: Deleted ${oldRequests.length} old completed requests`);
    }
  } catch (error) {
    console.error('Error during request cleanup:', error);
  }
  
  // MongoDB GridFS handles all file storage - no local file cleanup needed
  console.log("✅ All files are stored in MongoDB GridFS - no local file cleanup required");
}

// Run attachment cleanup daily
setInterval(cleanupOldAttachments, 24 * 60 * 60 * 1000); // 24 hours

// HTTPS/HTTP Server Setup
function startServer() {
  const port = process.env.PORT || 3000;
  
  if (isProduction && process.env.SSL_KEY_PATH && process.env.SSL_CERT_PATH) {
    // HTTPS for production
    try {
      const privateKey = fs.readFileSync(process.env.SSL_KEY_PATH, 'utf8');
      const certificate = fs.readFileSync(process.env.SSL_CERT_PATH, 'utf8');
      const credentials = { key: privateKey, cert: certificate };
      
      const httpsServer = https.createServer(credentials, app);
      httpsServer.listen(port, () => {
        console.log(`🔒 Secure Shipping Portal running on https://localhost:${port}`);
        console.log(`🛡️ Security features enabled`);
        console.log(`📊 Performance monitoring available at /api/performance (admin only)`);
        console.log(`🔑 Admin username: admin (password set with ADMIN_PASSWORD)`);
      });
      
      // Redirect HTTP to HTTPS
      const httpApp = express();
      httpApp.use((req, res) => {
        res.redirect(301, `https://${req.headers.host}${req.url}`);
      });
      httpApp.listen(80, () => {
        console.log(`🔄 HTTP redirect server running on port 80`);
      });
      
    } catch (error) {
      console.error('❌ SSL certificate error:', error.message);
      console.log('🔄 Falling back to HTTP server...');
      startHttpServer();
    }
  } else {
    // HTTP for development
    startHttpServer();
  }
}

async function startHttpServer() {
  const port = process.env.PORT || 3000;
  
              // Initialize MongoDB if configured

              // Always try to use MongoDB if connection string is available
              if (process.env.MONGODB_URI || MONGODB_URI) {
                try {
                  console.log('🗄️ Initializing MongoDB connection...');
                  await connectToMongoDB();
                  await initializeCollections();
                  await createDefaultAdmin();
                  
                  // Run migration to move data from SQLite to MongoDB (if available)
                  console.log('🔄 Running data migration...');
                  try {
                    await runMigration();
                  } catch (migrationError) {
                    console.log('ℹ️ Migration skipped or failed:', migrationError.message);
                    // Continue without migration - this is normal in production
                  }
                  
                  // Start cleanup service
                  CleanupService.scheduleCleanup();
                  console.log('✅ MongoDB initialized successfully');
                } catch (error) {
                  console.error('❌ MongoDB initialization failed:', error);
                  console.log('🔄 Falling back to SQLite database');
                }
              } else {
                console.log('💾 Using SQLite database (local)');

              }
  
  app.listen(port, () => {
    console.log(`🌐 Shipping Portal running on http://localhost:${port}`);
    console.log(`🛡️ Security features enabled (development mode)`);
    console.log(`📊 Performance monitoring available at /api/performance (admin only)`);
    console.log(`🔑 Admin username: admin (password set with ADMIN_PASSWORD)`);
    if (!isProduction) {
      console.log(`⚠️  For production: Set NODE_ENV=production and configure SSL certificates`);
    }
  });
}

// Start the server
startServer();
