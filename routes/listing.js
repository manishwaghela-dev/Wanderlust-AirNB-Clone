const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const User = require("../models/user.js");
const ExpressError = require("../utils/ExpressError.js");
const { LISTING_CATEGORIES } = require("../schema.js");
const {
  isLoggedIn,
  isOwner,
  validateListing,
  validateReport,
  upload,
} = require("../middleware.js");
const { resolveCoordinates, isValidCoordinates } = require("../utils/geocode.js");

function parseAmenities(rawAmenities) {
  if (Array.isArray(rawAmenities)) {
    return rawAmenities.map((a) => String(a).trim()).filter(Boolean);
  }
  if (typeof rawAmenities === "string") {
    return rawAmenities
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean);
  }
  return ["WiFi", "Kitchen", "Air conditioning"];
}

// Index route with search, category filter, price cap, sorting, and pagination
router.get(
  "/",
  wrapAsync(async (req, res) => {
    const {
      q = "",
      category = "",
      maxPrice = "",
      sort = "newest",
      page = "1",
    } = req.query;

    const filter = { status: "approved" };
    const trimmedQ = String(q).trim();
    if (trimmedQ) {
      const safe = trimmedQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(safe, "i");
      filter.$or = [{ title: rx }, { location: rx }, { country: rx }, { description: rx }];
    }

    if (category && LISTING_CATEGORIES.includes(category)) {
      filter.category = category;
    }

    const numericMax = Number(maxPrice);
    if (maxPrice !== "" && Number.isFinite(numericMax) && numericMax > 0) {
      filter.price = { $lte: numericMax };
    }

    let sortObj = { createdAt: -1 };
    if (sort === "price_asc") sortObj = { price: 1 };
    else if (sort === "price_desc") sortObj = { price: -1 };

    const limit = 12;
    const currentPage = Math.max(1, Number.parseInt(page, 10) || 1);
    const totalCount = await Listing.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const safePage = Math.min(currentPage, totalPages);

    const allListings = await Listing.find(filter)
      .sort(sortObj)
      .skip((safePage - 1) * limit)
      .limit(limit)
      .populate("reviews");

    res.render("listings/index.ejs", {
      allListings,
      categories: LISTING_CATEGORIES,
      filters: { q: trimmedQ, category, maxPrice, sort },
      pagination: { currentPage: safePage, totalPages, totalCount },
    });
  })
);

// New listing form
router.get("/new", isLoggedIn, (req, res) => {
  res.render("listings/new.ejs", { categories: LISTING_CATEGORIES });
});

// Show route
router.get(
  "/:id",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id)
      .populate({
        path: "reviews",
        populate: { path: "author", select: "username fullName" },
      })
      .populate("owner", "username fullName email");

    if (!listing) {
      req.flash("error", "The listing you requested does not exist.");
      return res.redirect("/listings");
    }

    const isOwnerUser = req.user && listing.owner && listing.owner._id.equals(req.user._id);
    const isAdminUser = req.user && req.user.role === "admin";
    if (listing.status !== "approved" && !isOwnerUser && !isAdminUser) {
      req.flash("error", "This listing is currently unavailable or awaiting approval.");
      return res.redirect("/listings");
    }

    const upcomingBookings = await Booking.find({
      listing: listing._id,
      status: "confirmed",
      checkOut: { $gte: new Date() },
    })
      .select("checkIn checkOut")
      .sort({ checkIn: 1 })
      .lean();

    const avgRating = listing.reviews.length
      ? (
          listing.reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) /
          listing.reviews.length
        ).toFixed(1)
      : null;

    res.render("listings/show.ejs", { listing, upcomingBookings, avgRating });
  })
);

// Create listing
router.post(
  "/",
  isLoggedIn,
  upload.single("listingImage"),
  validateListing,
  wrapAsync(async (req, res) => {
    const listingData = { ...req.body.listing };
    listingData.amenities = parseAmenities(listingData.amenities);

    if (req.file) {
      listingData.image = {
        url: `/uploads/${req.file.filename}`,
        filename: req.file.filename,
      };
    } else if (!listingData.image || !listingData.image.url) {
      listingData.image = { url: "", filename: "listingimage" };
    }

    const submittedCoords = listingData.coordinates;
    const parsedLat = submittedCoords && submittedCoords.lat !== "" && submittedCoords.lat != null
      ? Number(submittedCoords.lat)
      : NaN;
    const parsedLng = submittedCoords && submittedCoords.lng !== "" && submittedCoords.lng != null
      ? Number(submittedCoords.lng)
      : NaN;

    if (isValidCoordinates(parsedLat, parsedLng)) {
      listingData.coordinates = { lat: parsedLat, lng: parsedLng };
      listingData.locationVerified = true;
      listingData.formattedAddress =
        (listingData.formattedAddress || "").trim() ||
        `${listingData.location}, ${listingData.country}`;
    } else {
      const resolved = await resolveCoordinates(listingData.location, listingData.country);
      if (!resolved || !isValidCoordinates(resolved.lat, resolved.lng)) {
        throw new ExpressError(
          400,
          `Could not verify accurate coordinates for "${listingData.location}, ${listingData.country}". Please use Location Search or click on the map to pin the property location.`
        );
      }
      listingData.coordinates = { lat: resolved.lat, lng: resolved.lng };
      listingData.formattedAddress =
        (listingData.formattedAddress || "").trim() || resolved.formattedAddress;
      listingData.locationVerified = true;
    }

    const newListing = new Listing(listingData);
    newListing.owner = req.user._id;
    newListing.status = req.user.role === "admin" ? "approved" : "pending";
    await newListing.save();

    if (req.user.role === "guest") {
      await User.findByIdAndUpdate(req.user._id, { role: "host" });
    }

    req.flash(
      "success",
      newListing.status === "approved"
        ? "New listing created and published!"
        : "New listing created and submitted for admin approval!"
    );
    res.redirect(`/listings/${newListing._id}`);
  })
);

// Edit form
router.get(
  "/:id/edit",
  isLoggedIn,
  isOwner,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
      req.flash("error", "Listing not found.");
      return res.redirect("/listings");
    }
    res.render("listings/edit.ejs", { listing, categories: LISTING_CATEGORIES });
  })
);

// Update listing
router.put(
  "/:id",
  isLoggedIn,
  isOwner,
  upload.single("listingImage"),
  validateListing,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const existing = await Listing.findById(id);
    if (!existing) {
      req.flash("error", "Listing not found.");
      return res.redirect("/listings");
    }

    const updatedData = { ...req.body.listing };
    updatedData.amenities = parseAmenities(updatedData.amenities);

    if (req.file) {
      updatedData.image = {
        url: `/uploads/${req.file.filename}`,
        filename: req.file.filename,
      };
    } else if (!updatedData.image || !updatedData.image.url) {
      updatedData.image = existing.image;
    }

    const submittedCoords = updatedData.coordinates;
    const parsedLat = submittedCoords && submittedCoords.lat !== "" && submittedCoords.lat != null
      ? Number(submittedCoords.lat)
      : NaN;
    const parsedLng = submittedCoords && submittedCoords.lng !== "" && submittedCoords.lng != null
      ? Number(submittedCoords.lng)
      : NaN;

    const locationChanged =
      updatedData.location !== existing.location ||
      updatedData.country !== existing.country;

    if (isValidCoordinates(parsedLat, parsedLng)) {
      updatedData.coordinates = { lat: parsedLat, lng: parsedLng };
      updatedData.locationVerified = true;
      updatedData.formattedAddress =
        (updatedData.formattedAddress || "").trim() ||
        `${updatedData.location}, ${updatedData.country}`;
    } else if (locationChanged || !existing.coordinates || !isValidCoordinates(existing.coordinates.lat, existing.coordinates.lng)) {
      const resolved = await resolveCoordinates(updatedData.location, updatedData.country);
      if (!resolved || !isValidCoordinates(resolved.lat, resolved.lng)) {
        throw new ExpressError(
          400,
          `Could not verify accurate coordinates for "${updatedData.location}, ${updatedData.country}". Please search or pin the location on the map.`
        );
      }
      updatedData.coordinates = { lat: resolved.lat, lng: resolved.lng };
      updatedData.formattedAddress =
        (updatedData.formattedAddress || "").trim() || resolved.formattedAddress;
      updatedData.locationVerified = true;
    } else {
      updatedData.coordinates = existing.coordinates;
    }

    await Listing.findByIdAndUpdate(id, updatedData, { runValidators: true });
    req.flash("success", "Listing updated successfully!");
    res.redirect(`/listings/${id}`);
  })
);

// Report inappropriate listing
router.post(
  "/:id/report",
  isLoggedIn,
  validateReport,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
      req.flash("error", "Listing not found.");
      return res.redirect("/listings");
    }
    if (listing.owner && listing.owner.equals(req.user._id)) {
      req.flash("error", "You cannot report your own listing.");
      return res.redirect(`/listings/${id}`);
    }

    const alreadyReported = (listing.reports || []).some(
      (r) => r.reporter && r.reporter.equals(req.user._id) && r.status === "open"
    );
    if (alreadyReported) {
      req.flash("error", "You have already submitted an open report for this listing.");
      return res.redirect(`/listings/${id}`);
    }

    listing.reports.push({
      reporter: req.user._id,
      reason: req.body.report.reason,
      details: req.body.report.details || "",
      status: "open",
    });
    listing.isReported = true;
    await listing.save();

    req.flash("success", "Thank you. This listing has been reported to administrators for review.");
    res.redirect(`/listings/${id}`);
  })
);

// Delete listing
router.delete(
  "/:id",
  isLoggedIn,
  isOwner,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    await Listing.findByIdAndDelete(id);
    req.flash("success", "Listing deleted successfully.");
    res.redirect("/listings");
  })
);

module.exports = router;
