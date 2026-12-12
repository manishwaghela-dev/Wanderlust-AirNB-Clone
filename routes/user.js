const express = require("express");
const router = express.Router();
const passport = require("passport");
const User = require("../models/user.js");
const wrapAsync = require("../utils/wrapAsync.js");
const { saveRedirectUrl } = require("../middleware.js");

router.get("/signup", (req, res) => {
  res.render("users/signup.ejs");
});

router.post(
  "/signup",
  wrapAsync(async (req, res, next) => {
    try {
      const { username, email, fullName, phone, role, password } = req.body;
      if (!username || !email || !password) {
        req.flash("error", "Username, email, and password are required.");
        return res.redirect("/signup");
      }
      if (password.length < 6) {
        req.flash("error", "Password must be at least 6 characters long.");
        return res.redirect("/signup");
      }

      // Only allow guest or host self-registration; admin cannot be self-assigned
      const safeRole = role === "host" ? "host" : "guest";

      const newUser = new User({
        email: email.trim().toLowerCase(),
        username: username.trim(),
        fullName: (fullName || "").trim(),
        phone: (phone || "").trim(),
        role: safeRole,
        isActive: true,
      });

      const registeredUser = await User.register(newUser, password);
      req.login(registeredUser, (err) => {
        if (err) return next(err);
        req.flash("success", `Welcome to WanderLust, ${registeredUser.username}!`);
        res.redirect(safeRole === "host" ? "/listings/new" : "/listings");
      });
    } catch (err) {
      req.flash("error", err.message || "Could not create account.");
      res.redirect("/signup");
    }
  })
);

router.get("/login", (req, res) => {
  res.render("users/login.ejs");
});

router.post(
  "/login",
  saveRedirectUrl,
  passport.authenticate("local", {
    failureRedirect: "/login",
    failureFlash: true,
  }),
  (req, res, next) => {
    if (req.user && req.user.isActive === false) {
      return req.logout((err) => {
        if (err) return next(err);
        req.flash("error", "Your account has been deactivated by an administrator.");
        return res.redirect("/login");
      });
    }
    req.flash("success", `Welcome back, ${req.user.username}!`);
    const fallbackUrl = req.user.role === "admin" ? "/admin" : "/listings";
    const redirectUrl = res.locals.redirectUrl || fallbackUrl;
    delete req.session.redirectUrl;
    res.redirect(redirectUrl);
  }
);

router.post("/logout", (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.flash("success", "You have logged out.");
    res.redirect("/listings");
  });
});

// Keep GET /logout for convenience in bookmarks/links if ever visited
router.get("/logout", (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.flash("success", "You have logged out.");
    res.redirect("/listings");
  });
});

module.exports = router;
