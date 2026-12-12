const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const { isLoggedIn, isBookingGuest, validateBooking } = require("../middleware.js");
const {
  createPaymentOrder,
  verifyPaymentSignature,
  createSandboxPaymentPayload,
  getRazorpayCredentials,
} = require("../services/paymentService.js");

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function parseUtcMidnight(input) {
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function getTodayUtcMidnight() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

async function confirmVerifiedBooking(booking, { orderId, paymentId, signature }) {
  if (!booking.razorpayOrderId || booking.razorpayOrderId !== orderId) {
    booking.status = "payment_failed";
    booking.paymentStatus = "failed";
    booking.failureReason = "Payment order ID mismatch.";
    await booking.save();
    return { ok: false, statusCode: 400, error: "Payment order mismatch detected." };
  }

  const valid = verifyPaymentSignature({
    orderId,
    paymentId,
    signature,
    provider: booking.paymentProvider,
  });

  if (!valid) {
    booking.status = "payment_failed";
    booking.paymentStatus = "failed";
    booking.failureReason = "Payment signature verification failed.";
    await booking.save();
    return { ok: false, statusCode: 400, error: "Payment verification failed: invalid signature." };
  }

  // Re-verify no confirmed overlap occurred during payment window
  const overlapping = await Booking.findOne({
    _id: { $ne: booking._id },
    listing: booking.listing,
    status: "confirmed",
    checkIn: { $lt: booking.checkOut },
    checkOut: { $gt: booking.checkIn },
  });

  if (overlapping) {
    booking.status = "cancelled";
    booking.paymentStatus = "refunded";
    booking.cancelledAt = new Date();
    booking.cancellationReason = "Dates were booked by another guest before payment completed (auto-refunded).";
    await booking.save();
    return {
      ok: false,
      statusCode: 409,
      error: "These dates were just confirmed by another guest. Your payment has been marked for refund.",
    };
  }

  booking.status = "confirmed";
  booking.paymentStatus = "paid";
  booking.razorpayPaymentId = paymentId;
  booking.razorpaySignature = signature;
  booking.paidAt = new Date();
  booking.failureReason = "";
  await booking.save();

  return { ok: true };
}

// List current user's trips and host reservations
router.get(
  "/bookings",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const myBookings = await Booking.find({ guest: req.user._id })
      .populate("listing")
      .sort({ createdAt: -1 });

    const hostedListings = await Listing.find({ owner: req.user._id }).select("_id title status price");
    const hostedIds = hostedListings.map((l) => l._id);

    const hostBookings = hostedIds.length
      ? await Booking.find({ listing: { $in: hostedIds } })
          .populate("listing")
          .populate("guest", "username email fullName")
          .sort({ createdAt: -1 })
      : [];

    const hostEarnings = hostBookings
      .filter((b) => b.status === "confirmed" && b.paymentStatus === "paid")
      .reduce((sum, b) => sum + (Number(b.totalPrice) || 0), 0);

    res.render("bookings/index.ejs", {
      myBookings,
      hostBookings,
      hostedListings,
      hostEarnings,
    });
  })
);

// Step 1: Validate booking & create pending booking + payment order
router.post(
  "/listings/:id/bookings",
  isLoggedIn,
  validateBooking,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
      req.flash("error", "Listing not found.");
      return res.redirect("/listings");
    }

    if (listing.status && listing.status !== "approved") {
      req.flash("error", "This property is not currently approved for booking.");
      return res.redirect(`/listings/${id}`);
    }

    if (listing.owner && listing.owner.equals(req.user._id)) {
      req.flash("error", "You cannot book your own listing.");
      return res.redirect(`/listings/${id}`);
    }

    const checkIn = parseUtcMidnight(req.body.booking.checkIn);
    const checkOut = parseUtcMidnight(req.body.booking.checkOut);
    const guests = Number(req.body.booking.guests);

    if (!checkIn || !checkOut) {
      req.flash("error", "Invalid check-in or check-out dates.");
      return res.redirect(`/listings/${id}`);
    }

    const todayUtc = getTodayUtcMidnight();
    if (checkIn < todayUtc) {
      req.flash("error", "Check-in date cannot be in the past.");
      return res.redirect(`/listings/${id}`);
    }

    const nights = Math.round((checkOut - checkIn) / MS_PER_DAY);
    if (nights < 1) {
      req.flash("error", "Minimum stay is 1 night.");
      return res.redirect(`/listings/${id}`);
    }

    const maxGuests = listing.maxGuests || 4;
    if (!Number.isInteger(guests) || guests < 1 || guests > maxGuests) {
      req.flash("error", `This property accommodates between 1 and ${maxGuests} guests.`);
      return res.redirect(`/listings/${id}`);
    }

    // Check date overlap with confirmed bookings only
    const overlapping = await Booking.findOne({
      listing: listing._id,
      status: "confirmed",
      checkIn: { $lt: checkOut },
      checkOut: { $gt: checkIn },
    });

    if (overlapping) {
      req.flash("error", "Selected dates overlap with an existing confirmed reservation. Please choose different dates.");
      return res.redirect(`/listings/${id}`);
    }

    // Server-side price calculation (never trust client price)
    const pricePerNight = Number(listing.price) || 0;
    const totalPrice = nights * pricePerNight;
    if (totalPrice <= 0) {
      req.flash("error", "Invalid listing price for online checkout.");
      return res.redirect(`/listings/${id}`);
    }

    const booking = new Booking({
      listing: listing._id,
      guest: req.user._id,
      checkIn,
      checkOut,
      guests,
      nights,
      pricePerNight,
      totalPrice,
      status: "pending",
      paymentStatus: "pending",
    });

    try {
      const order = await createPaymentOrder({
        bookingId: booking._id,
        amountInr: totalPrice,
        receipt: `wl_${String(booking._id).slice(-12)}`,
      });
      booking.razorpayOrderId = order.orderId;
      booking.paymentProvider = order.provider;
      booking.amountPaise = order.amountPaise;
      booking.currency = order.currency;
      await booking.save();
    } catch (err) {
      req.flash("error", `Could not initialize payment order: ${err.message}`);
      return res.redirect(`/listings/${id}`);
    }

    res.redirect(`/bookings/${booking._id}/checkout`);
  })
);

// Step 2: Payment Checkout Page
router.get(
  "/bookings/:bookingId/checkout",
  isLoggedIn,
  isBookingGuest,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId)
      .populate("listing")
      .populate("guest", "username email fullName phone");

    if (!booking || !booking.listing) {
      req.flash("error", "Booking or listing no longer exists.");
      return res.redirect("/bookings");
    }

    if (booking.status === "confirmed" && booking.paymentStatus === "paid") {
      return res.redirect(`/bookings/${booking._id}/confirmation`);
    }

    if (booking.status === "cancelled") {
      req.flash("error", "This booking has been cancelled.");
      return res.redirect("/bookings");
    }

    // Refresh order if retrying after a failed payment
    if (booking.status === "payment_failed" || !booking.razorpayOrderId) {
      const order = await createPaymentOrder({
        bookingId: booking._id,
        amountInr: booking.totalPrice,
        receipt: `wl_${String(booking._id).slice(-12)}`,
      });
      booking.razorpayOrderId = order.orderId;
      booking.paymentProvider = order.provider;
      booking.amountPaise = order.amountPaise;
      booking.currency = order.currency;
      booking.status = "pending";
      booking.paymentStatus = "pending";
      await booking.save();
    }

    const { keyId } = getRazorpayCredentials();
    const isLiveRazorpay = booking.paymentProvider === "razorpay_test" && Boolean(keyId);

    res.render("bookings/checkout.ejs", {
      booking,
      razorpayKeyId: isLiveRazorpay ? keyId : "rzp_test_sandbox_local",
      isLiveRazorpay,
    });
  })
);

// Step 3a: Verify Razorpay Payment Signature (JSON or Form)
router.post(
  "/bookings/:bookingId/verify-payment",
  isLoggedIn,
  isBookingGuest,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId);
    const wantsJson = req.is("application/json") || req.accepts(["html", "json"]) === "json";

    if (!booking) {
      if (wantsJson) return res.status(404).json({ error: "Booking not found." });
      req.flash("error", "Booking not found.");
      return res.redirect("/bookings");
    }

    if (booking.status === "confirmed" && booking.paymentStatus === "paid") {
      if (wantsJson) return res.json({ success: true, redirectUrl: `/bookings/${booking._id}/confirmation` });
      return res.redirect(`/bookings/${booking._id}/confirmation`);
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    const result = await confirmVerifiedBooking(booking, {
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
    });

    if (!result.ok) {
      if (wantsJson) {
        return res.status(result.statusCode || 400).json({ error: result.error });
      }
      req.flash("error", result.error);
      return res.redirect(`/bookings/${booking._id}/checkout`);
    }

    req.flash("success", "Payment verified! Your booking is now confirmed.");
    if (wantsJson) {
      return res.json({ success: true, redirectUrl: `/bookings/${booking._id}/confirmation` });
    }
    res.redirect(`/bookings/${booking._id}/confirmation`);
  })
);

// Step 3b: Local Sandbox Payment Action (used only when live Razorpay keys are not configured)
router.post(
  "/bookings/:bookingId/sandbox-pay",
  isLoggedIn,
  isBookingGuest,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId);
    if (!booking) {
      req.flash("error", "Booking not found.");
      return res.redirect("/bookings");
    }

    if (booking.paymentProvider !== "sandbox_simulator") {
      req.flash("error", "Sandbox simulator endpoint is disabled when live Razorpay mode is active.");
      return res.redirect(`/bookings/${booking._id}/checkout`);
    }

    const outcome = String(req.body.outcome || "success");
    if (outcome === "cancel") {
      booking.status = "cancelled";
      booking.paymentStatus = "cancelled";
      booking.cancelledAt = new Date();
      booking.cancellationReason = "Payment cancelled by guest at checkout";
      await booking.save();
      req.flash("error", "Payment was cancelled. No reservation was confirmed.");
      return res.redirect("/bookings");
    }

    if (outcome === "fail") {
      booking.status = "payment_failed";
      booking.paymentStatus = "failed";
      booking.failureReason = "Simulated payment decline in sandbox checkout.";
      await booking.save();
      req.flash("error", "Payment failed (sandbox simulation). You can retry payment or cancel.");
      return res.redirect(`/bookings/${booking._id}/checkout`);
    }

    // Generate server-signed sandbox payload and run the exact same HMAC verification
    const payload = createSandboxPaymentPayload(booking.razorpayOrderId);
    const result = await confirmVerifiedBooking(booking, {
      orderId: payload.razorpay_order_id,
      paymentId: payload.razorpay_payment_id,
      signature: payload.razorpay_signature,
    });

    if (!result.ok) {
      req.flash("error", result.error);
      return res.redirect(`/bookings/${booking._id}/checkout`);
    }

    req.flash("success", "Sandbox payment verified! Your booking is confirmed.");
    res.redirect(`/bookings/${booking._id}/confirmation`);
  })
);

// Handle Razorpay client-side failure notification
router.post(
  "/bookings/:bookingId/payment-failed",
  isLoggedIn,
  isBookingGuest,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId);
    if (booking && booking.status !== "confirmed") {
      booking.status = "payment_failed";
      booking.paymentStatus = "failed";
      booking.failureReason = String((req.body && req.body.reason) || "Payment failed during gateway authorization.").slice(0, 250);
      await booking.save();
    }
    if (req.is("application/json")) {
      return res.json({ recorded: true, redirectUrl: `/bookings/${bookingId}/checkout` });
    }
    req.flash("error", "Payment failed. Please try again.");
    res.redirect(`/bookings/${bookingId}/checkout`);
  })
);

// Handle Razorpay modal dismissal / cancellation
router.post(
  "/bookings/:bookingId/payment-cancelled",
  isLoggedIn,
  isBookingGuest,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId);
    if (booking && booking.status === "pending") {
      booking.status = "cancelled";
      booking.paymentStatus = "cancelled";
      booking.cancelledAt = new Date();
      booking.cancellationReason = "Checkout dismissed by guest";
      await booking.save();
    }
    if (req.is("application/json")) {
      return res.json({ recorded: true, redirectUrl: "/bookings" });
    }
    req.flash("error", "Payment cancelled.");
    res.redirect("/bookings");
  })
);

// Step 4: Booking Confirmation & Receipt Page
router.get(
  "/bookings/:bookingId/confirmation",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId)
      .populate("listing")
      .populate("guest", "username email fullName");

    if (!booking) {
      req.flash("error", "Booking not found.");
      return res.redirect("/bookings");
    }

    const isGuest = booking.guest && booking.guest._id.equals(req.user._id);
    const isAdminUser = req.user.role === "admin";
    if (!isGuest && !isAdminUser) {
      req.flash("error", "You do not have permission to view this confirmation.");
      return res.redirect("/bookings");
    }

    if (booking.status !== "confirmed" || booking.paymentStatus !== "paid") {
      return res.redirect(`/bookings/${booking._id}/checkout`);
    }

    res.render("bookings/confirmation.ejs", { booking });
  })
);

// Cancel a booking (guest)
router.patch(
  "/bookings/:bookingId/cancel",
  isLoggedIn,
  isBookingGuest,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId);
    if (!booking) {
      req.flash("error", "Booking not found.");
      return res.redirect("/bookings");
    }
    if (booking.status === "cancelled") {
      req.flash("error", "This booking is already cancelled.");
      return res.redirect("/bookings");
    }

    booking.status = "cancelled";
    booking.cancelledAt = new Date();
    booking.cancellationReason = String((req.body && req.body.reason) || "Cancelled by guest").trim().slice(0, 200);
    if (booking.paymentStatus === "paid") {
      booking.paymentStatus = "refunded";
    } else if (booking.paymentStatus === "pending") {
      booking.paymentStatus = "cancelled";
    }

    await booking.save();
    req.flash(
      "success",
      booking.paymentStatus === "refunded"
        ? "Your booking has been cancelled and refund status recorded."
        : "Your booking has been cancelled."
    );
    res.redirect("/bookings");
  })
);

module.exports = router;
