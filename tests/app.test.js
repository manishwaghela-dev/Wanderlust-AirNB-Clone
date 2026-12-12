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
const { createSandboxPaymentPayload } = require("../services/paymentService.js");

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
  let adminClient;
  let extraGuestClient;
  let createdListingId;
  let createdReviewId;

  before(async () => {
    let mongoUrl = process.env.TEST_MONGO_URL;
    if (!mongoUrl) {
      const dbPort = await getFreePort();
      dbDir = path.join(__dirname, "..", `.tmp-mongo-${process.pid}-${Date.now()}`);
      fs.mkdirSync(dbDir, { recursive: true });
      const mongodBin = findMongodPath();
      mongodProc = spawn(
        mongodBin,
        ["--dbpath", dbDir, "--port", String(dbPort), "--bind_ip", "127.0.0.1"],
        { stdio: "ignore" }
      );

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

    // Seed admin account directly in DB (public /signup cannot self-assign admin)
    const adminUser = new User({
      username: "admin_test",
      email: "admin@wanderlust.test",
      fullName: "System Admin",
      role: "admin",
      isActive: true,
    });
    await User.register(adminUser, "AdminPass123!");

    hostClient = new CookieClient(baseUrl);
    guestClient = new CookieClient(baseUrl);
    adminClient = new CookieClient(baseUrl);
    extraGuestClient = new CookieClient(baseUrl);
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

  it("registers host and guest users (ignoring forged admin role) and enforces auth", async () => {
    const anonNew = await fetch(`${baseUrl}/listings/new`, { redirect: "manual" });
    assert.equal(anonNew.status, 302);
    assert.equal(anonNew.headers.get("location"), "/login");

    const hostSignup = await hostClient.postForm("/signup", {
      fullName: "Host One",
      username: "hostone",
      email: "hostone@example.com",
      role: "host",
      password: "Password123!",
    });
    assert.equal(hostSignup.status, 302);
    assert.equal(hostSignup.headers.get("location"), "/listings/new");

    // Attempt to forge role=admin via public signup -> must be downgraded to guest
    const guestSignup = await guestClient.postForm("/signup", {
      fullName: "Guest One",
      username: "guestone",
      email: "guestone@example.com",
      role: "admin",
      password: "Password123!",
    });
    assert.equal(guestSignup.status, 302);
    assert.equal(guestSignup.headers.get("location"), "/listings");

    const guestDoc = await User.findOne({ username: "guestone" });
    assert.equal(guestDoc.role, "guest");

    await extraGuestClient.postForm("/signup", {
      fullName: "Guest Two",
      username: "guesttwo",
      email: "guesttwo@example.com",
      role: "guest",
      password: "Password123!",
    });
  });

  it("enforces admin RBAC and logs in admin via /admin/login", async () => {
    // Non-admin cannot access /admin
    const guestAdminTry = await guestClient.request("/admin");
    assert.equal(guestAdminTry.status, 302);
    assert.equal(guestAdminTry.headers.get("location"), "/listings");

    // Non-admin cannot sign in via /admin/login
    const guestPortalLogin = await new CookieClient(baseUrl).postForm("/admin/login", {
      username: "guestone",
      password: "Password123!",
    });
    assert.equal(guestPortalLogin.status, 302);
    assert.equal(guestPortalLogin.headers.get("location"), "/admin/login");

    // Valid admin logs in
    const adminLogin = await adminClient.postForm("/admin/login", {
      username: "admin_test",
      password: "AdminPass123!",
    });
    assert.equal(adminLogin.status, 302);
    assert.equal(adminLogin.headers.get("location"), "/admin");

    const dashRes = await adminClient.request("/admin");
    assert.equal(dashRes.status, 200);
    const dashHtml = await dashRes.text();
    assert.match(dashHtml, /Platform Overview/);
    assert.match(dashHtml, /Total Users/);
  });

  it("validates location search, rejects unresolvable locations, and handles listing moderation", async () => {
    // Geocode search API returns Udaipur coordinates
    const geoRes = await fetch(`${baseUrl}/api/geocode/search?q=Udaipur`);
    assert.equal(geoRes.status, 200);
    const geoJson = await geoRes.json();
    assert.ok(geoJson.count >= 1);
    assert.ok(Math.abs(geoJson.results[0].lat - 24.5854) < 0.5);

    // Invalid geocode reverse coordinates rejected
    const badReverse = await fetch(`${baseUrl}/api/geocode/reverse?lat=999&lng=0`);
    assert.equal(badReverse.status, 400);

    // Unresolvable invalid location without pinned coordinates is rejected (no fake default coordinates)
    const invalidLocRes = await hostClient.postForm("/listings", {
      "listing[title]": "Invalid Location Villa",
      "listing[description]": "Testing that completely non-existent places without coordinates fail validation.",
      "listing[price]": "2500",
      "listing[location]": "XyzUnresolvablePlace999888",
      "listing[country]": "NowhereLand999",
      "listing[category]": "Lakefront",
      "listing[maxGuests]": "4",
    });
    assert.equal(invalidLocRes.status, 400);

    // Valid location creates pending listing with accurate coordinates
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
    assert.equal(createdDoc.status, "pending");
    assert.equal(createdDoc.coordinates.lat, 24.5854);
    assert.equal(createdDoc.coordinates.lng, 73.7125);
    assert.equal(createdDoc.locationVerified, true);

    // Pending listing is hidden from public /listings search until approved
    const beforeApprove = await fetch(`${baseUrl}/listings?category=Lakefront&q=Udaipur`);
    assert.doesNotMatch(await beforeApprove.text(), /Sunset Lake Villa/);

    // Admin approves the listing
    const approveRes = await adminClient.request(`/admin/listings/${createdListingId}/approve?_method=PATCH`, {
      method: "POST",
    });
    assert.equal(approveRes.status, 302);

    const afterApprove = await fetch(`${baseUrl}/listings?category=Lakefront&q=Udaipur&maxPrice=3000`);
    assert.equal(afterApprove.status, 200);
    assert.match(await afterApprove.text(), /Sunset Lake Villa/);

    // Edit form renders cleanly
    const editFormRes = await hostClient.request(`/listings/${createdListingId}/edit`);
    assert.equal(editFormRes.status, 200);
    const editHtml = await editFormRes.text();
    assert.doesNotMatch(editHtml, /\[object Object\]/);
    assert.match(editHtml, /locationPickerMap/);

    // Update listing with pinned coordinates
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
      "listing[coordinates][lat]": "24.5854",
      "listing[coordinates][lng]": "73.7125",
    });
    assert.equal(updateRes.status, 302);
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
    assert.equal((await Listing.findById(createdListingId)).title, "Sunset Lake Villa Updated");
  });

  it("handles guest listing reporting and admin report moderation", async () => {
    const reportRes = await guestClient.postForm(`/listings/${createdListingId}/report`, {
      "report[reason]": "Inaccurate location or photos",
      "report[details]": "Testing report workflow",
    });
    assert.equal(reportRes.status, 302);

    const reportedListing = await Listing.findById(createdListingId);
    assert.equal(reportedListing.isReported, true);
    assert.equal(reportedListing.reports.length, 1);

    const adminListings = await adminClient.request("/admin/listings?reported=true");
    assert.equal(adminListings.status, 200);
    assert.match(await adminListings.text(), /Sunset Lake Villa Updated/);

    // Admin dismisses report
    await adminClient.request(`/admin/listings/${createdListingId}/dismiss-reports?_method=PATCH`, {
      method: "POST",
    });
    const afterDismiss = await Listing.findById(createdListingId);
    assert.equal(afterDismiss.isReported, false);
    assert.equal(afterDismiss.reports[0].status, "dismissed");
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

    const aiStatus = await fetch(`${baseUrl}/api/ai/status`);
    assert.equal(aiStatus.status, 200);

    const aiSearchRes = await guestClient.postJson("/api/ai/search", {
      query: "lakefront stay in Udaipur under 3500",
    });
    assert.equal(aiSearchRes.status, 200);
    const searchJson = await aiSearchRes.json();
    assert.ok(searchJson.count >= 1);
    assert.ok(searchJson.listings.some((l) => String(l._id) === createdListingId));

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

    const summaryRes = await guestClient.postJson(`/api/ai/listings/${createdListingId}/review-summary`, {});
    assert.equal(summaryRes.status, 200);
    assert.ok((await summaryRes.json()).summaryText);

    const conciergeRes = await guestClient.postJson(`/api/ai/listings/${createdListingId}/concierge`, {
      question: "How many guests can stay here?",
    });
    assert.equal(conciergeRes.status, 200);
    assert.ok((await conciergeRes.json()).answer);
  });

  it("executes complete booking, server price calc, sandbox payment verification, overlap prevention, and cancellation", async () => {
    const d1 = new Date(Date.now() + 10 * 86400000).toISOString().split("T")[0];
    const d2 = new Date(Date.now() + 13 * 86400000).toISOString().split("T")[0];
    const pastDate = new Date(Date.now() - 2 * 86400000).toISOString().split("T")[0];

    // Past check-in rejected
    await guestClient.postForm(`/listings/${createdListingId}/bookings`, {
      "booking[checkIn]": pastDate,
      "booking[checkOut]": d1,
      "booking[guests]": "2",
    });
    assert.equal(await Booking.countDocuments({ listing: createdListingId }), 0);

    // Exceeding guest capacity rejected
    await guestClient.postForm(`/listings/${createdListingId}/bookings`, {
      "booking[checkIn]": d1,
      "booking[checkOut]": d2,
      "booking[guests]": "12",
    });
    assert.equal(await Booking.countDocuments({ listing: createdListingId }), 0);

    // Host cannot book own listing
    await hostClient.postForm(`/listings/${createdListingId}/bookings`, {
      "booking[checkIn]": d1,
      "booking[checkOut]": d2,
      "booking[guests]": "2",
    });
    assert.equal(await Booking.countDocuments({ listing: createdListingId }), 0);

    // Guest initiates booking -> creates pending booking + payment order, redirects to checkout
    const bookRes = await guestClient.postForm(`/listings/${createdListingId}/bookings`, {
      "booking[checkIn]": d1,
      "booking[checkOut]": d2,
      "booking[guests]": "2",
    });
    assert.equal(bookRes.status, 302);
    const checkoutLoc = bookRes.headers.get("location");
    assert.match(checkoutLoc, /^\/bookings\/[a-f0-9]{24}\/checkout$/);
    const bookingId = checkoutLoc.split("/")[2];

    let booking = await Booking.findById(bookingId);
    assert.equal(booking.status, "pending");
    assert.equal(booking.paymentStatus, "pending");
    assert.equal(booking.nights, 3);
    assert.equal(booking.totalPrice, 3 * 2800);
    assert.ok(booking.razorpayOrderId.startsWith("order_sbx_"));

    // Checkout page renders
    const checkoutPage = await guestClient.request(`/bookings/${bookingId}/checkout`);
    assert.equal(checkoutPage.status, 200);
    assert.match(await checkoutPage.text(), /Complete Your Reservation/);

    // Invalid payment signature is rejected
    const badVerify = await guestClient.postJson(`/bookings/${bookingId}/verify-payment`, {
      razorpay_order_id: booking.razorpayOrderId,
      razorpay_payment_id: "pay_fake_123",
      razorpay_signature: "tampered_signature",
    });
    assert.equal(badVerify.status, 400);
    booking = await Booking.findById(bookingId);
    assert.equal(booking.status, "payment_failed");
    assert.equal(booking.paymentStatus, "failed");

    // Re-open checkout refreshes pending status & order, then verify valid HMAC signature
    await guestClient.request(`/bookings/${bookingId}/checkout`);
    booking = await Booking.findById(bookingId);
    assert.equal(booking.status, "pending");

    const validPayload = createSandboxPaymentPayload(booking.razorpayOrderId);
    const goodVerify = await guestClient.postJson(`/bookings/${bookingId}/verify-payment`, validPayload);
    assert.equal(goodVerify.status, 200);
    const verifyJson = await goodVerify.json();
    assert.equal(verifyJson.success, true);

    booking = await Booking.findById(bookingId);
    assert.equal(booking.status, "confirmed");
    assert.equal(booking.paymentStatus, "paid");
    assert.ok(booking.razorpayPaymentId.startsWith("pay_sbx_"));
    assert.ok(booking.paidAt);

    // Confirmation page renders receipt
    const confirmPage = await guestClient.request(`/bookings/${bookingId}/confirmation`);
    assert.equal(confirmPage.status, 200);
    assert.match(await confirmPage.text(), /Booking Confirmed/);

    // Overlapping date booking is rejected once confirmed
    const dOverlapStart = new Date(Date.now() + 11 * 86400000).toISOString().split("T")[0];
    const dOverlapEnd = new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0];
    await extraGuestClient.postForm(`/listings/${createdListingId}/bookings`, {
      "booking[checkIn]": dOverlapStart,
      "booking[checkOut]": dOverlapEnd,
      "booking[guests]": "2",
    });
    assert.equal(await Booking.countDocuments({ listing: createdListingId }), 1);

    // Simulate failed and cancelled payment flows on non-overlapping future dates
    const d3 = new Date(Date.now() + 20 * 86400000).toISOString().split("T")[0];
    const d4 = new Date(Date.now() + 22 * 86400000).toISOString().split("T")[0];
    const book2Res = await extraGuestClient.postForm(`/listings/${createdListingId}/bookings`, {
      "booking[checkIn]": d3,
      "booking[checkOut]": d4,
      "booking[guests]": "2",
    });
    const booking2Id = book2Res.headers.get("location").split("/")[2];
    await extraGuestClient.postForm(`/bookings/${booking2Id}/sandbox-pay`, { outcome: "fail" });
    assert.equal((await Booking.findById(booking2Id)).paymentStatus, "failed");
    await extraGuestClient.postForm(`/bookings/${booking2Id}/sandbox-pay`, { outcome: "cancel" });
    assert.equal((await Booking.findById(booking2Id)).status, "cancelled");

    // Guest trips & host reservations dashboard
    const tripsRes = await guestClient.request("/bookings");
    assert.equal(tripsRes.status, 200);
    assert.match(await tripsRes.text(), /Sunset Lake Villa Updated/);

    const hostDashRes = await hostClient.request("/bookings");
    assert.equal(hostDashRes.status, 200);
    assert.match(await hostDashRes.text(), /Confirmed Host Earnings/);

    // Admin bookings monitoring page shows payment details
    const adminBookingsRes = await adminClient.request("/admin/bookings");
    assert.equal(adminBookingsRes.status, 200);
    assert.match(await adminBookingsRes.text(), /pay_sbx_/);

    // Guest cancels confirmed booking -> paymentStatus becomes refunded
    const cancelRes = await guestClient.request(`/bookings/${bookingId}/cancel?_method=PATCH`, {
      method: "POST",
    });
    assert.equal(cancelRes.status, 302);
    const cancelled = await Booking.findById(bookingId);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.paymentStatus, "refunded");
  });

  it("allows admin to deactivate/activate users and blocks deactivated user login", async () => {
    const guestTwo = await User.findOne({ username: "guesttwo" });
    assert.equal(guestTwo.isActive, true);

    // Deactivate guesttwo
    await adminClient.request(`/admin/users/${guestTwo._id}/toggle-status?_method=PATCH`, {
      method: "POST",
    });
    assert.equal((await User.findById(guestTwo._id)).isActive, false);

    // Deactivated user cannot log in
    const blockedLogin = await new CookieClient(baseUrl).postForm("/login", {
      username: "guesttwo",
      password: "Password123!",
    });
    assert.equal(blockedLogin.status, 302);
    assert.equal(blockedLogin.headers.get("location"), "/login");

    // Deactivated user's existing session is invalidated
    const kickedRes = await extraGuestClient.request("/bookings");
    assert.equal(kickedRes.status, 302);
    assert.equal(kickedRes.headers.get("location"), "/login");

    // Reactivate guesttwo
    await adminClient.request(`/admin/users/${guestTwo._id}/toggle-status?_method=PATCH`, {
      method: "POST",
    });
    assert.equal((await User.findById(guestTwo._id)).isActive, true);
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

  it("renders auth, new listing, listing index, and admin pages cleanly without EJS errors", async () => {
    const [loginPage, signupPage, adminLoginPage, newPage, indexPage, adminUsers] = await Promise.all([
      fetch(`${baseUrl}/login`),
      fetch(`${baseUrl}/signup`),
      fetch(`${baseUrl}/admin/login`),
      hostClient.request("/listings/new"),
      fetch(`${baseUrl}/listings`),
      adminClient.request("/admin/users"),
    ]);

    assert.equal(loginPage.status, 200);
    assert.equal(signupPage.status, 200);
    assert.equal(adminLoginPage.status, 200);
    assert.equal(newPage.status, 200);
    assert.equal(indexPage.status, 200);
    assert.equal(adminUsers.status, 200);
    assert.match(await newPage.text(), /Search &amp; Confirm Property Location/);
  });
});
