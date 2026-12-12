const express = require("express");
const router = express.Router();
const { rateLimit } = require("express-rate-limit");
const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const {
  isGeminiConfigured,
  parseSmartSearchQuery,
  draftListingWithAI,
  summarizeListingReviews,
  askListingConcierge,
} = require("../services/geminiService.js");
const { isLoggedIn } = require("../middleware.js");

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many AI requests. Please wait a moment and try again." },
});

router.use(aiLimiter);

// Status check
router.get("/status", (req, res) => {
  res.json({
    geminiConfigured: isGeminiConfigured(),
    mode: isGeminiConfigured() ? "live" : "fallback",
  });
});

// Natural-language AI Search
router.post(
  "/search",
  wrapAsync(async (req, res) => {
    const query = typeof req.body.query === "string" ? req.body.query.trim() : "";
    if (!query) {
      return res.status(400).json({ error: "Please enter a search query." });
    }

    const parsed = await parseSmartSearchQuery(query);
    const filter = { status: "approved" };

    if (parsed.category) {
      filter.category = parsed.category;
    }
    if (parsed.maxPrice) {
      filter.price = { $lte: parsed.maxPrice };
    }
    const textParts = [parsed.location, parsed.country, parsed.keywords]
      .filter((s) => typeof s === "string" && s.trim().length > 0)
      .map((s) => s.trim());

    if (textParts.length > 0) {
      const regexConditions = textParts.map((term) => {
        const safe = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const rx = new RegExp(safe, "i");
        return {
          $or: [{ title: rx }, { description: rx }, { location: rx }, { country: rx }],
        };
      });
      filter.$and = regexConditions;
    }

    let matches = await Listing.find(filter).limit(12).lean();
    if (matches.length === 0 && parsed.category) {
      // Relax keyword constraints if category matched
      const relaxed = { status: "approved", category: parsed.category };
      if (parsed.maxPrice) relaxed.price = { $lte: parsed.maxPrice };
      matches = await Listing.find(relaxed).limit(12).lean();
    }

    res.json({
      filters: parsed,
      count: matches.length,
      listings: matches,
    });
  })
);

// Host AI Listing Drafter
router.post(
  "/draft-listing",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const { location = "", country = "", category = "Trending", price = "", notes = "" } = req.body || {};
    if (!location.trim() && !country.trim() && !notes.trim()) {
      return res.status(400).json({
        error: "Enter at least a location, country, or short notes so AI can draft your listing.",
      });
    }
    const draft = await draftListingWithAI({ location, country, category, price, notes });
    res.json(draft);
  })
);

// Guest Review Summary (cached on Listing)
router.post(
  "/listings/:id/review-summary",
  wrapAsync(async (req, res) => {
    const listing = await Listing.findById(req.params.id).populate("reviews");
    if (!listing) {
      return res.status(404).json({ error: "Listing not found." });
    }

    const reviewCount = listing.reviews.length;
    if (
      listing.aiSummary &&
      listing.aiSummary.summaryText &&
      listing.aiSummary.reviewCount === reviewCount
    ) {
      return res.json({
        ...listing.aiSummary.toObject ? listing.aiSummary.toObject() : listing.aiSummary,
        cached: true,
        poweredBy: isGeminiConfigured() ? "gemini" : "fallback",
      });
    }

    const summary = await summarizeListingReviews({
      title: listing.title,
      location: listing.location,
      country: listing.country,
      reviews: listing.reviews,
    });

    listing.aiSummary = {
      highlights: summary.highlights,
      considerations: summary.considerations,
      summaryText: summary.summaryText,
      reviewCount,
      updatedAt: new Date(),
    };
    await listing.save();

    res.json({
      ...summary,
      cached: false,
    });
  })
);

// Listing AI Concierge Q&A
router.post(
  "/listings/:id/concierge",
  wrapAsync(async (req, res) => {
    const question = typeof req.body.question === "string" ? req.body.question.trim() : "";
    if (!question) {
      return res.status(400).json({ error: "Please enter a question." });
    }
    const listing = await Listing.findById(req.params.id).lean();
    if (!listing) {
      return res.status(404).json({ error: "Listing not found." });
    }
    const result = await askListingConcierge({ listing, question });
    res.json(result);
  })
);

module.exports = router;
