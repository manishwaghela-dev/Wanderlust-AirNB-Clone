require("dotenv").config();
const mongoose = require("mongoose");
const initdata = require("./data.js");
const Listing = require("../models/listing.js");
const Review = require("../models/review.js");
const Booking = require("../models/booking.js");
const User = require("../models/user.js");
const { lookupOfflineCoordinates } = require("../utils/geocode.js");

const MONGO_URL = process.env.MONGO_URL || "mongodb://127.0.0.1:27017/wanderlust";

function inferCategory(title = "", description = "") {
  const text = `${title} ${description}`.toLowerCase();
  if (text.includes("beach") || text.includes("island") || text.includes("maldives") || text.includes("ocean")) {
    return "Beachfront";
  }
  if (text.includes("lake")) return "Lakefront";
  if (text.includes("mountain") || text.includes("ski") || text.includes("alps") || text.includes("chalet")) {
    return "Mountain";
  }
  if (text.includes("cabin") || text.includes("treehouse")) return "Cabins";
  if (text.includes("villa") || text.includes("penthouse") || text.includes("luxury") || text.includes("castle") || text.includes("oasis")) {
    return "Luxury";
  }
  if (text.includes("city") || text.includes("loft") || text.includes("apartment") || text.includes("brownstone") || text.includes("canal")) {
    return "City";
  }
  if (text.includes("cottage") || text.includes("tuscany") || text.includes("cotswolds")) {
    return "Countryside";
  }
  if (text.includes("safari")) return "Unique Stays";
  return "Trending";
}

function inferAmenities(category) {
  const base = ["WiFi", "Kitchen", "Air conditioning"];
  if (category === "Beachfront") return [...base, "Beach access", "Ocean view", "Patio"];
  if (category === "Mountain" || category === "Cabins") return [...base, "Fireplace", "Mountain view", "Free parking"];
  if (category === "Luxury") return [...base, "Private pool", "Concierge", "Gym"];
  if (category === "City") return [...base, "Dedicated workspace", "Elevator", "Washer"];
  return [...base, "Free parking", "Garden"];
}

async function main() {
  await mongoose.connect(MONGO_URL);
  console.log("Connected to DB Successfully");

  let adminUser = await User.findOne({ username: process.env.ADMIN_USERNAME || "admin" });
  if (!adminUser) {
    adminUser = new User({
      username: process.env.ADMIN_USERNAME || "admin",
      email: "admin@wanderlust.dev",
      fullName: "WanderLust Platform Admin",
      role: "admin",
      isActive: true,
    });
    await User.register(adminUser, process.env.ADMIN_PASSWORD || "Admin@WanderLust2026");
  }

  let demoHost = await User.findOne({ username: "wanderlust_host" });
  if (!demoHost) {
    demoHost = new User({
      username: "wanderlust_host",
      email: "host@wanderlust.dev",
      fullName: "WanderLust Official Host",
      role: "host",
      isActive: true,
    });
    await User.register(demoHost, process.env.DEMO_HOST_PASSWORD || "WanderLust@2026");
  } else if (demoHost.role !== "host") {
    demoHost.role = "host";
    await demoHost.save();
  }

  let demoGuest = await User.findOne({ username: "wanderlust_guest" });
  if (!demoGuest) {
    demoGuest = new User({
      username: "wanderlust_guest",
      email: "guest@wanderlust.dev",
      fullName: "WanderLust Demo Guest",
      role: "guest",
      isActive: true,
    });
    await User.register(demoGuest, process.env.DEMO_GUEST_PASSWORD || "Guest@2026");
  }

  await Booking.deleteMany({});
  await Review.deleteMany({});
  await Listing.deleteMany({});

  const enrichedListings = initdata.data.map((item) => {
    const category = inferCategory(item.title, item.description);
    const coords = lookupOfflineCoordinates(item.location, item.country);
    return {
      ...item,
      owner: demoHost._id,
      category,
      maxGuests: category === "Luxury" ? 8 : category === "City" ? 3 : 4,
      amenities: inferAmenities(category),
      coordinates: coords ? { lat: coords.lat, lng: coords.lng } : { lat: null, lng: null },
      formattedAddress: coords ? coords.formattedAddress : `${item.location}, ${item.country}`,
      locationVerified: Boolean(coords),
      status: "approved",
    };
  });

  await Listing.insertMany(enrichedListings);
  console.log(`Initialized ${enrichedListings.length} listings successfully.`);
  await mongoose.connection.close();
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
