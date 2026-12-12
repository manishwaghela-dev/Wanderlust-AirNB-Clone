if (process.env.NODE_ENV !== "production") {
  require("dotenv").config();
}

const express = require("express");
const mongoose = require("mongoose");
const path = require("path");
const crypto = require("crypto");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const session = require("express-session");
const connectMongoPkg = require("connect-mongo");
const MongoStore = connectMongoPkg.MongoStore || connectMongoPkg.default;
const flash = require("connect-flash");
const passport = require("passport");
const LocalStrategy = require("passport-local");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");

const ExpressError = require("./utils/ExpressError.js");
const User = require("./models/user.js");
const listingRouter = require("./routes/listing.js");
const reviewRouter = require("./routes/review.js");
const userRouter = require("./routes/user.js");
const bookingRouter = require("./routes/booking.js");
const aiRouter = require("./routes/ai.js");
const adminRouter = require("./routes/admin.js");
const geocodeRouter = require("./routes/geocode.js");
const { isGeminiConfigured } = require("./services/geminiService.js");

const DEFAULT_MONGO_URL = "mongodb://127.0.0.1:27017/wanderlust";

function getSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 8) {
    return process.env.SESSION_SECRET.trim();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET environment variable must be set in production.");
  }
  // Ephemeral secret per process in local dev when .env is absent
  return crypto.randomBytes(32).toString("hex");
}

function createApp(options = {}) {
  const app = express();
  const mongoUrl = options.mongoUrl || process.env.MONGO_URL || DEFAULT_MONGO_URL;
  const sessionSecret = options.sessionSecret || getSessionSecret();
  const isProd = process.env.NODE_ENV === "production";

  if (isProd) {
    app.set("trust proxy", 1);
  }

  app.engine("ejs", ejsMate);
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "views"));

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            "'unsafe-inline'",
            "https://cdn.jsdelivr.net",
            "https://unpkg.com",
            "https://checkout.razorpay.com",
          ],
          styleSrc: [
            "'self'",
            "'unsafe-inline'",
            "https://cdn.jsdelivr.net",
            "https://cdnjs.cloudflare.com",
            "https://fonts.googleapis.com",
            "https://unpkg.com",
          ],
          fontSrc: [
            "'self'",
            "https://cdnjs.cloudflare.com",
            "https://fonts.gstatic.com",
          ],
          imgSrc: ["'self'", "data:", "blob:", "https:", "http:"],
          frameSrc: ["'self'", "https://api.razorpay.com", "https://checkout.razorpay.com"],
          connectSrc: [
            "'self'",
            "https://nominatim.openstreetmap.org",
            "https://api.razorpay.com",
            "https://lumberjack.razorpay.com",
          ],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(methodOverride("_method"));
  app.use(express.static(path.join(__dirname, "public")));

  const sessionConfig = {
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  };

  if (!options.useMemorySessionStore) {
    const store = MongoStore.create({
      mongoUrl,
      crypto: { secret: sessionSecret },
      touchAfter: 24 * 3600,
    });
    store.on("error", (err) => {
      console.error("Mongo session store error:", err.message);
    });
    sessionConfig.store = store;
  }

  app.use(session(sessionConfig));
  app.use(flash());

  app.use(passport.initialize());
  app.use(passport.session());
  passport.use(new LocalStrategy(User.authenticate()));
  passport.serializeUser(User.serializeUser());
  passport.deserializeUser(User.deserializeUser());

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 50,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use("/login", authLimiter);
  app.use("/signup", authLimiter);

  app.use((req, res, next) => {
    if (req.user && req.user.isActive === false) {
      return req.logout((err) => {
        if (err) return next(err);
        req.flash("error", "Your account has been deactivated by an administrator.");
        return res.redirect("/login");
      });
    }
    res.locals.success = req.flash("success");
    res.locals.error = req.flash("error");
    res.locals.currUser = req.user || null;
    res.locals.geminiConfigured = isGeminiConfigured();
    res.locals.currentPath = req.path;
    next();
  });

  // Root & Health routes
  app.get("/", (req, res) => {
    res.redirect("/listings");
  });

  app.get("/health", (req, res) => {
    res.json({
      status: "ok",
      dbReadyState: mongoose.connection.readyState,
      geminiConfigured: isGeminiConfigured(),
    });
  });

  app.get("/privacy", (req, res) => {
    res.render("legal/privacy.ejs");
  });

  app.get("/terms", (req, res) => {
    res.render("legal/terms.ejs");
  });

  // Feature routers
  app.use("/admin", adminRouter);
  app.use("/listings", listingRouter);
  app.use("/listings/:id/reviews", reviewRouter);
  app.use("/", userRouter);
  app.use("/", bookingRouter);
  app.use("/api/ai", aiRouter);
  app.use("/api/geocode", geocodeRouter);

  // 404 catch-all
  app.use((req, res, next) => {
    next(new ExpressError(404, "Page Not Found!"));
  });

  // Global error handler
  app.use((err, req, res, next) => {
    let { statusCode = 500, message = "Something went wrong!" } = err;
    if (err.name === "CastError") {
      statusCode = 400;
      message = "Invalid resource identifier.";
    }
    if (err.code === "LIMIT_FILE_SIZE") {
      statusCode = 400;
      message = "Uploaded image exceeds the 5 MB size limit.";
    }
    if (isProd && statusCode >= 500) {
      message = "An unexpected server error occurred. Please try again later.";
    }

    if (req.originalUrl.startsWith("/api/")) {
      return res.status(statusCode).json({ error: message });
    }
    res.status(statusCode).render("error.ejs", { message, statusCode });
  });

  return app;
}

async function startServer() {
  const mongoUrl = process.env.MONGO_URL || DEFAULT_MONGO_URL;
  const port = Number.parseInt(process.env.PORT, 10) || 8080;

  await mongoose.connect(mongoUrl);
  console.log("Connected to MongoDB successfully");

  const app = createApp({ mongoUrl });
  return app.listen(port, () => {
    console.log(`WanderLust server running on http://localhost:${port}`);
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error("Failed to start WanderLust server:", err);
    process.exit(1);
  });
}

module.exports = { createApp, startServer };
