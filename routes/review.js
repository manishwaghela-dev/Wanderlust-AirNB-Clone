const express = require("express");
const router = express.Router({ mergeParams: true });
const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const Review = require("../models/review.js");
const { validateReview, isLoggedIn, isReviewAuthor } = require("../middleware.js");

// Create review
router.post(
  "/",
  isLoggedIn,
  validateReview,
  wrapAsync(async (req, res) => {
    const listing = await Listing.findById(req.params.id);
    if (!listing) {
      req.flash("error", "Listing not found.");
      return res.redirect("/listings");
    }

    const newReview = new Review(req.body.review);
    newReview.author = req.user._id;
    listing.reviews.push(newReview);

    // Invalidate cached AI summary when reviews change
    listing.aiSummary = undefined;

    await newReview.save();
    await listing.save();

    req.flash("success", "Thank you! Your review has been posted.");
    res.redirect(`/listings/${listing._id}`);
  })
);

// Delete review
router.delete(
  "/:reviewId",
  isLoggedIn,
  isReviewAuthor,
  wrapAsync(async (req, res) => {
    const { id, reviewId } = req.params;
    await Listing.findByIdAndUpdate(id, {
      $pull: { reviews: reviewId },
      $unset: { aiSummary: "" },
    });
    await Review.findByIdAndDelete(reviewId);

    req.flash("success", "Review deleted.");
    res.redirect(`/listings/${id}`);
  })
);

module.exports = router;
