const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const { isLoggedIn, isBookingGuest, validateBooking } = require("../middleware.js");

const MS_PER_DAY = 1000 * 60 * 60 * 24;

// List current user's trips and host reservations
router.get(
  "/bookings",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const myBookings = await Booking.find({ guest: req.user._id })
      .populate("listing")
      .sort({ checkIn: -1 });

    const hostedListings = await Listing.find({ owner: req.user._id }).select("_id");
    const hostedIds = hostedListings.map((l) => l._id);

    const hostBookings = hostedIds.length
      ? await Booking.find({ listing: { $in: hostedIds } })
          .populate("listing")
          .populate("guest", "username email fullName")
          .sort({ checkIn: -1 })
      : [];

    res.render("bookings/index.ejs", { myBookings, hostBookings });
  })
);

// Create a booking on a listing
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

    if (listing.owner && listing.owner.equals(req.user._id)) {
      req.flash("error", "You cannot book your own listing.");
      return res.redirect(`/listings/${id}`);
    }

    const checkIn = new Date(req.body.booking.checkIn);
    const checkOut = new Date(req.body.booking.checkOut);
    const guests = Number(req.body.booking.guests);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    if (checkIn < todayStart) {
      req.flash("error", "Check-in date cannot be in the past.");
      return res.redirect(`/listings/${id}`);
    }

    const nights = Math.round((checkOut - checkIn) / MS_PER_DAY);
    if (nights < 1) {
      req.flash("error", "Minimum stay is 1 night.");
      return res.redirect(`/listings/${id}`);
    }

    const maxGuests = listing.maxGuests || 4;
    if (guests > maxGuests) {
      req.flash("error", `This property accommodates at most ${maxGuests} guests.`);
      return res.redirect(`/listings/${id}`);
    }

    // Check date overlap with existing confirmed bookings
    const overlapping = await Booking.findOne({
      listing: listing._id,
      status: "confirmed",
      checkIn: { $lt: checkOut },
      checkOut: { $gt: checkIn },
    });

    if (overlapping) {
      req.flash("error", "Selected dates overlap with an existing reservation. Please choose different dates.");
      return res.redirect(`/listings/${id}`);
    }

    const pricePerNight = Number(listing.price) || 0;
    const totalPrice = nights * pricePerNight;

    const booking = new Booking({
      listing: listing._id,
      guest: req.user._id,
      checkIn,
      checkOut,
      guests,
      nights,
      pricePerNight,
      totalPrice,
      status: "confirmed",
    });

    await booking.save();
    req.flash(
      "success",
      `Booking confirmed for ${nights} ${nights === 1 ? "night" : "nights"} (₹${totalPrice.toLocaleString("en-IN")})!`
    );
    res.redirect("/bookings");
  })
);

// Cancel a booking
router.patch(
  "/bookings/:bookingId/cancel",
  isLoggedIn,
  isBookingGuest,
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    const booking = await Booking.findById(bookingId);
    if (booking.status === "cancelled") {
      req.flash("error", "This booking is already cancelled.");
      return res.redirect("/bookings");
    }
    booking.status = "cancelled";
    await booking.save();
    req.flash("success", "Your booking has been cancelled.");
    res.redirect("/bookings");
  })
);

module.exports = router;
