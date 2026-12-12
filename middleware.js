const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const Listing = require("./models/listing.js");
const Review = require("./models/review.js");
const Booking = require("./models/booking.js");
const ExpressError = require("./utils/ExpressError.js");
const { listingSchema, reviewSchema, bookingSchema, reportSchema } = require("./schema.js");

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, "public", "uploads"));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".jpg";
    const safeExt = [".jpg", ".jpeg", ".png", ".webp", ".avif"].includes(ext) ? ext : ".jpg";
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${safeExt}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new ExpressError(400, "Only image files (JPG, PNG, WEBP, AVIF) are allowed."));
    }
  },
});

const isLoggedIn = (req, res, next) => {
  if (!req.isAuthenticated || !req.isAuthenticated()) {
    if (req.originalUrl.startsWith("/api/")) {
      return res.status(401).json({ error: "Authentication required. Please log in." });
    }
    req.session.redirectUrl = req.originalUrl;
    req.flash("error", "Please log in to continue.");
    return res.redirect("/login");
  }
  if (req.user && req.user.isActive === false) {
    return req.logout((err) => {
      if (err) return next(err);
      if (req.originalUrl.startsWith("/api/")) {
        return res.status(403).json({ error: "Your account has been deactivated by an administrator." });
      }
      req.flash("error", "Your account has been deactivated by an administrator.");
      return res.redirect("/login");
    });
  }
  next();
};

const isAdmin = (req, res, next) => {
  if (!req.isAuthenticated || !req.isAuthenticated() || !req.user) {
    if (req.originalUrl.startsWith("/api/")) {
      return res.status(401).json({ error: "Admin authentication required." });
    }
    req.session.redirectUrl = req.originalUrl;
    req.flash("error", "Please log in with an administrator account.");
    return res.redirect("/admin/login");
  }
  if (req.user.isActive === false) {
    return req.logout((err) => {
      if (err) return next(err);
      req.flash("error", "Your administrator account is deactivated.");
      return res.redirect("/admin/login");
    });
  }
  if (req.user.role !== "admin") {
    if (req.originalUrl.startsWith("/api/")) {
      return res.status(403).json({ error: "Forbidden: Administrator privileges required." });
    }
    req.flash("error", "Access denied. Administrator privileges are required.");
    return res.redirect("/listings");
  }
  next();
};

const saveRedirectUrl = (req, res, next) => {
  if (req.session && req.session.redirectUrl) {
    res.locals.redirectUrl = req.session.redirectUrl;
  }
  next();
};

const isOwner = async (req, res, next) => {
  const { id } = req.params;
  const listing = await Listing.findById(id);
  if (!listing) {
    req.flash("error", "Listing not found.");
    return res.redirect("/listings");
  }
  if (!listing.owner || !res.locals.currUser || !listing.owner.equals(res.locals.currUser._id)) {
    req.flash("error", "You do not have permission to modify this listing.");
    return res.redirect(`/listings/${id}`);
  }
  next();
};

const isReviewAuthor = async (req, res, next) => {
  const { id, reviewId } = req.params;
  const review = await Review.findById(reviewId);
  if (!review) {
    req.flash("error", "Review not found.");
    return res.redirect(`/listings/${id}`);
  }
  if (!review.author || !res.locals.currUser || !review.author.equals(res.locals.currUser._id)) {
    req.flash("error", "You can only delete your own reviews.");
    return res.redirect(`/listings/${id}`);
  }
  next();
};

const isBookingGuest = async (req, res, next) => {
  const { bookingId } = req.params;
  const booking = await Booking.findById(bookingId);
  if (!booking) {
    req.flash("error", "Booking not found.");
    return res.redirect("/bookings");
  }
  if (!res.locals.currUser || !booking.guest.equals(res.locals.currUser._id)) {
    req.flash("error", "You do not have permission to manage this booking.");
    return res.redirect("/bookings");
  }
  next();
};

const validateListing = (req, res, next) => {
  const { error, value } = listingSchema.validate(req.body, { abortEarly: false });
  if (error) {
    const errMsg = error.details.map((el) => el.message).join(", ");
    throw new ExpressError(400, errMsg);
  }
  req.body = value;
  next();
};

const validateReview = (req, res, next) => {
  const { error, value } = reviewSchema.validate(req.body, { abortEarly: false });
  if (error) {
    const errMsg = error.details.map((el) => el.message).join(", ");
    throw new ExpressError(400, errMsg);
  }
  req.body = value;
  next();
};

const validateBooking = (req, res, next) => {
  const { error, value } = bookingSchema.validate(req.body, { abortEarly: false });
  if (error) {
    const errMsg = error.details.map((el) => el.message).join(", ");
    throw new ExpressError(400, errMsg);
  }
  req.body = value;
  next();
};

const validateReport = (req, res, next) => {
  const { error, value } = reportSchema.validate(req.body, { abortEarly: false });
  if (error) {
    const errMsg = error.details.map((el) => el.message).join(", ");
    throw new ExpressError(400, errMsg);
  }
  req.body = value;
  next();
};

module.exports = {
  upload,
  isLoggedIn,
  isAdmin,
  saveRedirectUrl,
  isOwner,
  isReviewAuthor,
  isBookingGuest,
  validateListing,
  validateReview,
  validateBooking,
  validateReport,
};
