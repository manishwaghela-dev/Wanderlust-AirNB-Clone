const express = require("express");
const router = express.Router();
const passport = require("passport");
const User = require("../models/user.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const wrapAsync = require("../utils/wrapAsync.js");
const { isLoggedIn, isAdmin } = require("../middleware.js");

// Admin login form
router.get("/login", (req, res) => {
  if (req.isAuthenticated && req.isAuthenticated() && req.user?.role === "admin") {
    return res.redirect("/admin");
  }
  res.render("admin/login.ejs");
});

// Admin login handler
router.post(
  "/login",
  passport.authenticate("local", {
    failureRedirect: "/admin/login",
    failureFlash: true,
  }),
  (req, res, next) => {
    if (!req.user || req.user.role !== "admin") {
      return req.logout((err) => {
        if (err) return next(err);
        req.flash("error", "Access denied. Administrator credentials are required.");
        return res.redirect("/admin/login");
      });
    }
    if (req.user.isActive === false) {
      return req.logout((err) => {
        if (err) return next(err);
        req.flash("error", "Your administrator account has been deactivated.");
        return res.redirect("/admin/login");
      });
    }
    req.flash("success", `Signed in to Admin Portal as ${req.user.username}.`);
    res.redirect("/admin");
  }
);

// Protect all subsequent /admin routes
router.use(isLoggedIn, isAdmin);

// Admin Dashboard Overview
router.get(
  "/",
  wrapAsync(async (req, res) => {
    const [
      totalUsers,
      totalHosts,
      totalGuests,
      inactiveUsers,
      totalListings,
      approvedListings,
      pendingListings,
      rejectedListings,
      reportedListingsCount,
      totalBookings,
      confirmedBookings,
      pendingBookings,
      failedBookings,
      cancelledBookings,
      revenueAgg,
      recentBookings,
      pendingQueue,
      reportedQueue,
    ] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ role: "host" }),
      User.countDocuments({ role: "guest" }),
      User.countDocuments({ isActive: false }),
      Listing.countDocuments({}),
      Listing.countDocuments({ status: "approved" }),
      Listing.countDocuments({ status: "pending" }),
      Listing.countDocuments({ status: "rejected" }),
      Listing.countDocuments({ isReported: true }),
      Booking.countDocuments({}),
      Booking.countDocuments({ status: "confirmed" }),
      Booking.countDocuments({ status: "pending" }),
      Booking.countDocuments({ status: "payment_failed" }),
      Booking.countDocuments({ status: "cancelled" }),
      Booking.aggregate([
        { $match: { status: "confirmed", paymentStatus: "paid" } },
        { $group: { _id: null, total: { $sum: "$totalPrice" } } },
      ]),
      Booking.find({})
        .populate("listing", "title location country")
        .populate("guest", "username email")
        .sort({ createdAt: -1 })
        .limit(8)
        .lean(),
      Listing.find({ status: "pending" })
        .populate("owner", "username email")
        .sort({ createdAt: -1 })
        .limit(6)
        .lean(),
      Listing.find({ isReported: true })
        .populate("owner", "username email")
        .populate("reports.reporter", "username")
        .sort({ updatedAt: -1 })
        .limit(6)
        .lean(),
    ]);

    const totalRevenue = revenueAgg.length > 0 ? revenueAgg[0].total : 0;

    res.render("admin/dashboard.ejs", {
      stats: {
        totalUsers,
        totalHosts,
        totalGuests,
        inactiveUsers,
        totalListings,
        approvedListings,
        pendingListings,
        rejectedListings,
        reportedListingsCount,
        totalBookings,
        confirmedBookings,
        pendingBookings,
        failedBookings,
        cancelledBookings,
        totalRevenue,
      },
      recentBookings,
      pendingQueue,
      reportedQueue,
    });
  })
);

// Manage Users
router.get(
  "/users",
  wrapAsync(async (req, res) => {
    const { role = "", status = "", q = "" } = req.query;
    const filter = {};
    if (["guest", "host", "admin"].includes(role)) {
      filter.role = role;
    }
    if (status === "active") filter.isActive = true;
    else if (status === "inactive") filter.isActive = false;

    const trimmedQ = String(q).trim();
    if (trimmedQ) {
      const safe = trimmedQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(safe, "i");
      filter.$or = [{ username: rx }, { email: rx }, { fullName: rx }];
    }

    const users = await User.find(filter).sort({ createdAt: -1 }).lean();

    const [listingCounts, bookingCounts] = await Promise.all([
      Listing.aggregate([{ $group: { _id: "$owner", count: { $sum: 1 } } }]),
      Booking.aggregate([{ $group: { _id: "$guest", count: { $sum: 1 } } }]),
    ]);

    const listingMap = new Map(listingCounts.map((x) => [String(x._id), x.count]));
    const bookingMap = new Map(bookingCounts.map((x) => [String(x._id), x.count]));

    const enrichedUsers = users.map((u) => ({
      ...u,
      listingCount: listingMap.get(String(u._id)) || 0,
      bookingCount: bookingMap.get(String(u._id)) || 0,
    }));

    res.render("admin/users.ejs", {
      users: enrichedUsers,
      filters: { role, status, q: trimmedQ },
    });
  })
);

// Activate or deactivate user
router.patch(
  "/users/:userId/toggle-status",
  wrapAsync(async (req, res) => {
    const { userId } = req.params;
    const targetUser = await User.findById(userId);
    if (!targetUser) {
      req.flash("error", "User not found.");
      return res.redirect("/admin/users");
    }
    if (targetUser._id.equals(req.user._id)) {
      req.flash("error", "You cannot deactivate your own administrator account.");
      return res.redirect("/admin/users");
    }

    targetUser.isActive = !targetUser.isActive;
    await targetUser.save();

    req.flash(
      "success",
      `User ${targetUser.username} has been ${targetUser.isActive ? "activated" : "deactivated"}.`
    );
    res.redirect("/admin/users");
  })
);

// Manage Listings & Reported Properties
router.get(
  "/listings",
  wrapAsync(async (req, res) => {
    const { status = "", reported = "", q = "" } = req.query;
    const filter = {};
    if (["pending", "approved", "rejected"].includes(status)) {
      filter.status = status;
    }
    if (reported === "true") {
      filter.isReported = true;
    }

    const trimmedQ = String(q).trim();
    if (trimmedQ) {
      const safe = trimmedQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(safe, "i");
      filter.$or = [{ title: rx }, { location: rx }, { country: rx }];
    }

    const listings = await Listing.find(filter)
      .populate("owner", "username email fullName")
      .populate("reports.reporter", "username email")
      .sort({ isReported: -1, createdAt: -1 })
      .lean();

    res.render("admin/listings.ejs", {
      listings,
      filters: { status, reported, q: trimmedQ },
    });
  })
);

// Approve listing
router.patch(
  "/listings/:id/approve",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findByIdAndUpdate(
      id,
      { status: "approved", rejectionReason: "" },
      { new: true }
    );
    if (!listing) {
      req.flash("error", "Listing not found.");
      return res.redirect("/admin/listings");
    }
    req.flash("success", `Listing "${listing.title}" has been approved.`);
    res.redirect(req.get("Referrer") || "/admin/listings");
  })
);

// Reject listing
router.patch(
  "/listings/:id/reject",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const reason = String((req.body && req.body.reason) || "Did not meet platform quality guidelines.").trim().slice(0, 300);
    const listing = await Listing.findByIdAndUpdate(
      id,
      { status: "rejected", rejectionReason: reason },
      { new: true }
    );
    if (!listing) {
      req.flash("error", "Listing not found.");
      return res.redirect("/admin/listings");
    }
    req.flash("success", `Listing "${listing.title}" has been rejected.`);
    res.redirect(req.get("Referrer") || "/admin/listings");
  })
);

// Dismiss open reports on a listing
router.patch(
  "/listings/:id/dismiss-reports",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
      req.flash("error", "Listing not found.");
      return res.redirect("/admin/listings");
    }
    listing.reports.forEach((r) => {
      if (r.status === "open") r.status = "dismissed";
    });
    listing.isReported = false;
    await listing.save();

    req.flash("success", `Open reports dismissed for "${listing.title}".`);
    res.redirect(req.get("Referrer") || "/admin/listings");
  })
);

// Delete listing (admin removal)
router.delete(
  "/listings/:id",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const deleted = await Listing.findByIdAndDelete(id);
    if (!deleted) {
      req.flash("error", "Listing not found.");
      return res.redirect("/admin/listings");
    }
    req.flash("success", `Listing "${deleted.title}" and its associated reviews/bookings were removed.`);
    res.redirect("/admin/listings");
  })
);

// Monitor Bookings & Payments
router.get(
  "/bookings",
  wrapAsync(async (req, res) => {
    const { status = "", paymentStatus = "" } = req.query;
    const filter = {};
    if (["pending", "confirmed", "payment_failed", "cancelled"].includes(status)) {
      filter.status = status;
    }
    if (["pending", "paid", "failed", "cancelled", "refunded"].includes(paymentStatus)) {
      filter.paymentStatus = paymentStatus;
    }

    const bookings = await Booking.find(filter)
      .populate("listing", "title location country price")
      .populate("guest", "username email fullName")
      .sort({ createdAt: -1 })
      .lean();

    res.render("admin/bookings.ejs", {
      bookings,
      filters: { status, paymentStatus },
    });
  })
);

// Admin cancel / refund booking
router.patch(
  "/bookings/:bookingId/cancel",
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId);
    if (!booking) {
      req.flash("error", "Booking not found.");
      return res.redirect("/admin/bookings");
    }
    if (booking.status === "cancelled") {
      req.flash("error", "Booking is already cancelled.");
      return res.redirect("/admin/bookings");
    }
    booking.status = "cancelled";
    booking.cancelledAt = new Date();
    booking.cancellationReason = String((req.body && req.body.reason) || "Cancelled by administrator").trim().slice(0, 200);
    if (booking.paymentStatus === "paid") {
      booking.paymentStatus = "refunded";
    } else if (booking.paymentStatus === "pending") {
      booking.paymentStatus = "cancelled";
    }
    await booking.save();

    req.flash("success", "Booking cancelled and status updated.");
    res.redirect("/admin/bookings");
  })
);

module.exports = router;
