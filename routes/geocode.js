const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const { searchLocations, reverseGeocode, isValidCoordinates } = require("../utils/geocode.js");

// Location search & autocomplete suggestions
router.get(
  "/search",
  wrapAsync(async (req, res) => {
    const q = String(req.query.q || "").trim();
    if (q.length < 2) {
      return res.status(400).json({
        error: "Please enter at least 2 characters to search for a location.",
        results: [],
      });
    }
    const { results, source } = await searchLocations(q, 6);
    res.json({
      query: q,
      source,
      count: results.length,
      results,
    });
  })
);

// Reverse geocode coordinates from interactive map pin
router.get(
  "/reverse",
  wrapAsync(async (req, res) => {
    const lat = Number.parseFloat(req.query.lat);
    const lng = Number.parseFloat(req.query.lng);
    if (!isValidCoordinates(lat, lng)) {
      return res.status(400).json({
        error: "Invalid latitude or longitude coordinates.",
      });
    }
    const result = await reverseGeocode(lat, lng);
    res.json(result);
  })
);

module.exports = router;
