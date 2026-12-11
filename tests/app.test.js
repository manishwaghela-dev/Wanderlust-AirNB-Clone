const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const mongoose = require("mongoose");

const { createApp } = require("../app.js");
const Listing = require("../models/listing.js");
const Review = require("../models/review.js");
const Booking = require("../models/booking.js");
const User = require("../models/user.js");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function findMongodPath() {
  if (process.env.MONGOD_PATH && fs.existsSync(process.env.MONGOD_PATH)) {
    return process.env.MONGOD_PATH;
  }
  const baseDir = "C:\\Program Files\\MongoDB\\Server";
  if (fs.existsSync(baseDir)) {
    const versions = fs.readdirSync(baseDir).sort().reverse();
    for (const ver of versions) {
      const candidate = path.join(baseDir, ver, "bin", "mongod.exe");
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return "mongod";
}

function waitForPort(port, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryConnect = () => {
      const socket = net.createConnection({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.end();
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for MongoDB on port ${port}`));
        } else {
          setTimeout(tryConnect, 200);
        }
      });
    };
    tryConnect();
  });
}

class CookieClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }

  _updateCookies(res) {
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const pair = raw.split(";")[0];
      const idx = pair.indexOf("=");
      if (idx > 0) {
        this.cookies.set(pair.slice(0, idx), pair.slice(idx + 1));
      }
    }
  }

  _cookieHeader() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  async request(urlPath, options = {}) {
    const headers = { ...(options.headers || {}) };
    const cookieStr = this._cookieHeader();
    if (cookieStr) headers.Cookie = cookieStr;

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      redirect: "manual",
      ...options,
      headers,
    });
    this._updateCookies(res);
    return res;
  }

  async postForm(urlPath, fields) {
    const body = new URLSearchParams(fields).toString();
    return this.request(urlPath, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
  }

  async postJson(urlPath, data) {
    return this.request(urlPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  }
}

describe("WanderLust End-to-End Integration Suite", () => {
  let mongodProc = null;
  let dbDir = null;
  let server = null;
  let baseUrl = "";

  let hostClient;
  let guestClient;
  let createdListingId;
  let createdReviewId;

  before(async () => {
    let mongoUrl = process.env.TEST_MONGO_URL;
    if (!mongoUrl) {
      const dbPort = await getFreePort();
      dbDir = path.join(__dirname, "..", `.tmp-mongo-${process.pid}-${Date.now()}`);
      fs.mkdirSync(dbDir, { recursive: true });
      const mongodBin = findMongodPath();
      mongodProc = spawn(mongodBin, [
        "--dbpath",
        dbDir,
        "--port",
        String(dbPort),
        "--bind_ip",
        "127.0.0.1",
      ], { stdio: "ignore" });

      await waitForPort(dbPort);
      mongoUrl = `mongodb://127.0.0.1:${dbPort}/wanderlust_test`;
    }

    await mongoose.connect(mongoUrl);
    const app = createApp({ mongoUrl, useMemorySessionStore: true });
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    hostClient = new CookieClient(baseUrl);
    guestClient = new CookieClient(baseUrl);
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    if (mongodProc) {
      mongodProc.kill();
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    if (dbDir && fs.existsSync(dbDir)) {
      fs.rmSync(dbDir, { recursive: true, force: true });
    }
  });

  it("serves health check, root redirect, and legal pages", async () => {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.status, "ok");

    const root = await fetch(`${baseUrl}/`, { redirect: "manual" });
    assert.equal(root.status, 302);
    assert.equal(root.headers.get("location"), "/listings");

    const privacy = await fetch(`${baseUrl}/privacy`);
    assert.equal(privacy.status, 200);

    const terms = await fetch(`${baseUrl}/terms`);
    assert.equal(terms.status, 200);
  });

  it("registers host and guest users and enforces login on protected routes", async () => {
    const anonNew = await fetch(`${baseUrl}/listings/new`, { redirect: "manual" });
    assert.equal(anonNew.status, 302);
    assert.equal(anonNew.headers.get("location"), "/login");

    const hostSignup = await hostClient.postForm("/signup", {
      fullName: "Host One",
      username: "hostone",
      email: "hostone@example.com",
      password: "Password123!",
    });
    assert.equal(hostSignup.status, 302);
    assert.equal(hostSignup.headers.get("location"), "/listings");

    const guestSignup = await guestClient.postForm("/signup", {
      fullName: "Guest One",
      username: "guestone",
      email: "guestone@example.com",
      password: "Password123!",
    });
    assert.equal(guestSignup.status, 302);
    assert.equal(guestSignup.headers.get("location"), "/listings");
  });

  it("creates, views, filters, and updates a listing (verifying P0 schema/edit fixes)", async () => {
    const createRes = await hostClient.postForm("/listings", {
      "listing[title]": "Sunset Lake Villa",
      "listing[description]": "A serene lakefront villa with panoramic mountain views and cozy fireplace.",
      "listing[price]": "2500",
      "listing[location]": "Udaipur",
      "listing[country]": "India",
      "listing[category]": "Lakefront",
      "listing[maxGuests]": "6",
      "listing[amenities]": "WiFi, Kitchen, Lake access",
      "listing[image][url]": "",
    });
    assert.equal(createRes.status, 302);
    const locHeader = createRes.headers.get("location");
    assert.match(locHeader, /^\/listings\/[a-f0-9]{24}$/);
    createdListingId = locHeader.split("/")[2];

    const createdDoc = await Listing.findById(createdListingId);
    assert.ok(createdDoc);
    assert.equal(createdDoc.title, "Sunset Lake Villa");
    assert.ok(createdDoc.image.url.startsWith("https://images.unsplash.com/"));
    assert.equal(createdDoc.coordinates.lat, 24.5854);

    // Search & category filter
    const filtered = await fetch(`${baseUrl}/listings?category=Lakefront&q=Udaipur&maxPrice=3000`);
    assert.equal(filtered.status, 200);
    const filteredHtml = await filtered.text();
    assert.match(filteredHtml, /Sunset Lake Villa/);

    // Edit form renders without type="image" or [object Object] bugs
    const editFormRes = await hostClient.request(`/listings/${createdListingId}/edit`);
    assert.equal(editFormRes.status, 200);
    const editHtml = await editFormRes.text();
    assert.doesNotMatch(editHtml, /\[object Object\]/);
    assert.doesNotMatch(editHtml, /type="image"/);

    // Update listing succeeds (previously broken by validateReview & lisitng typo)
    const updateRes = await hostClient.postForm(`/listings/${createdListingId}?_method=PUT`, {
      "listing[title]": "Sunset Lake Villa Updated",
      "listing[description]": "Updated serene lakefront villa with panoramic views and fast fiber WiFi.",
      "listing[price]": "2800",
      "listing[location]": "Udaipur",
      "listing[country]": "India",
      "listing[category]": "Lakefront",
      "listing[maxGuests]": "6",
      "listing[amenities]": "WiFi, Kitchen, Lake access",
      "listing[image][url]": createdDoc.image.url,
    });
    assert.equal(updateRes.status, 302);
    assert.equal(updateRes.headers.get("location"), `/listings/${createdListingId}`);

    const updatedDoc = await Listing.findById(createdListingId);
    assert.equal(updatedDoc.title, "Sunset Lake Villa Updated");
    assert.equal(updatedDoc.price, 2800);

    // Non-owner cannot edit listing
    const unauthorizedEdit = await guestClient.postForm(`/listings/${createdListingId}?_method=PUT`, {
      "listing[title]": "Hacked Title",
      "listing[description]": "Should not update because guest is not owner.",
      "listing[price]": "100",
      "listing[location]": "Udaipur",
      "listing[country]": "India",
    });
    assert.equal(unauthorizedEdit.status, 302);
    const afterUnauthorized = await Listing.findById(createdListingId);
    assert.equal(afterUnauthorized.title, "Sunset Lake Villa Updated");
  });

  it("handles review creation, AI summary, concierge Q&A, and AI search", async () => {
    const reviewRes = await guestClient.postForm(`/listings/${createdListingId}/reviews`, {
      "review[rating]": "5",
      "review[comment]": "Amazing lake view, spotless rooms, and super friendly host!",
    });
    assert.equal(reviewRes.status, 302);

    const listingWithReview = await Listing.findById(createdListingId).populate("reviews");
    assert.equal(listingWithReview.reviews.length, 1);
    createdReviewId = String(listingWithReview.reviews[0]._id);

    // AI status
    const aiStatus = await fetch(`${baseUrl}/api/ai/status`);
    assert.equal(aiStatus.status, 200);
    const statusJson = await aiStatus.json();
    assert.ok(["live", "fallback"].includes(statusJson.mode));

    // AI search
    const aiSearchRes = await guestClient.postJson("/api/ai/search", {
      query: "lakefront stay in Udaipur under 3500",
    });
    assert.equal(aiSearchRes.status, 200);
    const searchJson = await aiSearchRes.json();
    assert.ok(searchJson.count >= 1);
    assert.ok(searchJson.listings.some((l) => String(l._id) === createdListingId));

    // AI draft listing (blocked when unauthenticated, succeeds when authenticated)
    const anonDraft = await fetch(`${baseUrl}/api/ai/draft-listing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ location: "Goa", country: "India" }),
    });
    assert.equal(anonDraft.status, 401);

    const hostDraft = await hostClient.postJson("/api/ai/draft-listing", {
      location: "Goa",
      country: "India",
      category: "Beachfront",
      notes: "2BR villa steps from beach",
    });
    assert.equal(hostDraft.status, 200);
    const draftJson = await hostDraft.json();
    assert.ok(draftJson.title && draftJson.description);

    // AI review summary
    const summaryRes = await guestClient.postJson(`/api/ai/listings/${createdListingId}/review-summary`, {});
    assert.equal(summaryRes.status, 200);
    const summaryJson = await summaryRes.json();
    assert.ok(summaryJson.summaryText);

    // AI concierge
    const conciergeRes = await guestClient.postJson(`/api/ai/listings/${createdListingId}/concierge`, {
      question: "How many guests can stay here?",
    });
    assert.equal(conciergeRes.status, 200);
    const conciergeJson = await conciergeRes.json();
    assert.ok(conciergeJson.answer);

    // Host cannot delete guest's review
    const hostDelReview = await hostClient.request(
      `/listings/${createdListingId}/reviews/${createdReviewId}?_method=DELETE`,
      { method: "POST" }
    );
    assert.equal(hostDelReview.status, 302);
    assert.ok(await Review.findById(createdReviewId));
  });

  it("creates, validates overlap on, and cancels bookings", async () => {
    const d1 = new Date(Date.now() + 10 * 86400000).toISOString().split("T")[0];
    const d2 = new Date(Date.now() + 13 * 86400000).toISOString().split("T")[0];

    // Host cannot book own listing
    const selfBook = await hostClient.postForm(`/listings/${createdListingId}/bookings`, {
      "booking[checkIn]": d1,
      "booking[checkOut]": d2,
      "booking[guests]": "2",
    });
    assert.equal(selfBook.status, 302);
    assert.equal(await Booking.countDocuments({ listing: createdListingId }), 0);

    // Guest books listing for 3 nights
    const guestBook = await guestClient.postForm(`/listings/${createdListingId}/bookings`, {
      "booking[checkIn]": d1,
      "booking[checkOut]": d2,
      "booking[guests]": "2",
    });
    assert.equal(guestBook.status, 302);
    assert.equal(guestBook.headers.get("location"), "/bookings");

    const bookings = await Booking.find({ listing: createdListingId });
    assert.equal(bookings.length, 1);
    assert.equal(bookings[0].nights, 3);
    assert.equal(bookings[0].totalPrice, 3 * 2800);

    // Overlapping date booking is rejected
    const dOverlapStart = new Date(Date.now() + 11 * 86400000).toISOString().split("T")[0];
    const dOverlapEnd = new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0];
    await guestClient.postForm(`/listings/${createdListingId}/bookings`, {
      "booking[checkIn]": dOverlapStart,
      "booking[checkOut]": dOverlapEnd,
      "booking[guests]": "2",
    });
    assert.equal(await Booking.countDocuments({ listing: createdListingId }), 1);

    // Guest trips page renders booking
    const tripsRes = await guestClient.request("/bookings");
    assert.equal(tripsRes.status, 200);
    assert.match(await tripsRes.text(), /Sunset Lake Villa Updated/);

    // Guest cancels booking
    const cancelRes = await guestClient.request(`/bookings/${bookings[0]._id}/cancel?_method=PATCH`, {
      method: "POST",
    });
    assert.equal(cancelRes.status, 302);
    const cancelled = await Booking.findById(bookings[0]._id);
    assert.equal(cancelled.status, "cancelled");
  });

  it("handles missing/invalid IDs gracefully and cascades deletes", async () => {
    const missingId = new mongoose.Types.ObjectId();
    const missingRes = await fetch(`${baseUrl}/listings/${missingId}`, { redirect: "manual" });
    assert.equal(missingRes.status, 302);
    assert.equal(missingRes.headers.get("location"), "/listings");

    const invalidRes = await fetch(`${baseUrl}/listings/not-a-valid-id`);
    assert.equal(invalidRes.status, 400);

    // Deleting listing cascades to reviews and bookings
    const delRes = await hostClient.request(`/listings/${createdListingId}?_method=DELETE`, {
      method: "POST",
    });
    assert.equal(delRes.status, 302);
    assert.equal(await Listing.findById(createdListingId), null);
    assert.equal(await Review.findById(createdReviewId), null);
    assert.equal(await Booking.countDocuments({ listing: createdListingId }), 0);
  });

  it("renders auth, new listing, and listing index pages cleanly without EJS errors", async () => {
    const [loginPage, signupPage, newPage, indexPage] = await Promise.all([
      fetch(`${baseUrl}/login`),
      fetch(`${baseUrl}/signup`),
      hostClient.request("/listings/new"),
      fetch(`${baseUrl}/listings`),
    ]);

    assert.equal(loginPage.status, 200);
    assert.equal(signupPage.status, 200);
    assert.equal(newPage.status, 200);
    assert.equal(indexPage.status, 200);
    assert.match(await newPage.text(), /Gemini AI Host Assistant/);
  });
});
