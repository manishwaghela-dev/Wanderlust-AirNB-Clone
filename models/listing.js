const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const Review = require("./review.js");
const Booking = require("./booking.js");

const DEFAULT_LISTING_IMAGE =
  "https://images.unsplash.com/photo-1499793983690-e29da59ef1c2?auto=format&fit=crop&w=800&q=80";

const listingSchema = new Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    image: {
      url: {
        type: String,
        default: DEFAULT_LISTING_IMAGE,
        set: (v) => (!v || v.trim() === "" ? DEFAULT_LISTING_IMAGE : v.trim()),
      },
      filename: {
        type: String,
        default: "listingimage",
      },
    },
    price: {
      type: Number,
      required: true,
      min: 0,
      default: 1000,
    },
    location: {
      type: String,
      required: true,
      trim: true,
    },
    country: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: [
        "Trending",
        "Beachfront",
        "Mountain",
        "City",
        "Countryside",
        "Luxury",
        "Cabins",
        "Lakefront",
        "Unique Stays",
      ],
      default: "Trending",
    },
    maxGuests: {
      type: Number,
      min: 1,
      default: 4,
    },
    amenities: {
      type: [String],
      default: ["WiFi", "Kitchen", "Free parking"],
    },
    coordinates: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    formattedAddress: {
      type: String,
      trim: true,
      default: "",
    },
    locationVerified: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: "",
    },
    isReported: {
      type: Boolean,
      default: false,
      index: true,
    },
    reports: [
      {
        reporter: {
          type: Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },
        reason: {
          type: String,
          required: true,
          trim: true,
          maxlength: 120,
        },
        details: {
          type: String,
          trim: true,
          maxlength: 500,
          default: "",
        },
        status: {
          type: String,
          enum: ["open", "dismissed", "resolved"],
          default: "open",
        },
        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    reviews: [
      {
        type: Schema.Types.ObjectId,
        ref: "Review",
      },
    ],
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    aiSummary: {
      highlights: { type: [String], default: [] },
      considerations: { type: [String], default: [] },
      summaryText: { type: String, default: "" },
      reviewCount: { type: Number, default: 0 },
      updatedAt: { type: Date },
    },
  },
  { timestamps: true }
);

listingSchema.index({ title: "text", description: "text", location: "text", country: "text" });

// Cascade delete reviews and bookings when a listing is deleted
listingSchema.post("findOneAndDelete", async (listing) => {
  if (listing) {
    if (listing.reviews && listing.reviews.length > 0) {
      await Review.deleteMany({ _id: { $in: listing.reviews } });
    }
    await Booking.deleteMany({ listing: listing._id });
  }
});

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;
