const joi = require("joi");

const LISTING_CATEGORIES = [
  "Trending",
  "Beachfront",
  "Mountain",
  "City",
  "Countryside",
  "Luxury",
  "Cabins",
  "Lakefront",
  "Unique Stays",
];

const imageUrlValidator = (value, helpers) => {
  if (value === "" || value === null || value === undefined) {
    return value;
  }
  const trimmed = String(value).trim();
  if (trimmed.startsWith("/uploads/")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return trimmed;
    }
  } catch {
    // Fall through to validation error
  }
  return helpers.message("Image URL must be a valid http(s) URL or uploaded file path");
};

module.exports.LISTING_CATEGORIES = LISTING_CATEGORIES;

module.exports.listingSchema = joi.object({
  listing: joi.object({
    title: joi.string().trim().min(3).max(120).required(),
    description: joi.string().trim().min(10).max(2000).required(),
    country: joi.string().trim().min(2).max(100).required(),
    price: joi.number().required().min(0).max(1000000),
    location: joi.string().trim().min(2).max(120).required(),
    category: joi.string().valid(...LISTING_CATEGORIES).optional().default("Trending"),
    maxGuests: joi.number().integer().min(1).max(30).optional().default(4),
    amenities: joi.alternatives().try(
      joi.array().items(joi.string().trim().max(60)),
      joi.string().allow("", null)
    ).optional(),
    image: joi.object({
      url: joi.string().custom(imageUrlValidator).allow("", null).optional(),
      filename: joi.string().allow("", null).optional(),
    }).optional(),
    coordinates: joi.object({
      lat: joi.number().min(-90).max(90).allow("", null).optional(),
      lng: joi.number().min(-180).max(180).allow("", null).optional(),
    }).optional(),
    formattedAddress: joi.string().trim().max(250).allow("", null).optional(),
    locationVerified: joi.alternatives().try(joi.boolean(), joi.string().valid("true", "false")).optional(),
  }).required(),
});

module.exports.reportSchema = joi.object({
  report: joi.object({
    reason: joi.string().trim().min(3).max(120).required(),
    details: joi.string().trim().max(500).allow("", null).optional(),
  }).required(),
});

module.exports.reviewSchema = joi.object({
  review: joi.object({
    rating: joi.number().required().min(1).max(5),
    comment: joi.string().trim().min(2).max(1000).required(),
  }).required(),
});

module.exports.bookingSchema = joi.object({
  booking: joi.object({
    checkIn: joi.date().iso().required(),
    checkOut: joi.date().iso().greater(joi.ref("checkIn")).required().messages({
      "date.greater": "Check-out date must be after check-in date",
    }),
    guests: joi.number().integer().min(1).max(30).required(),
  }).required(),
});
