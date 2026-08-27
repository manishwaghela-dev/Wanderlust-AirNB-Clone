const express = require("express");
const app = express();
const mongoose = require("mongoose");
const Listing = require("./models/listing");
const path = require("path");
const { title } = require("process");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");  // upper level of ejs package for better level ejs templates.
const wrapAsync = require("./utils/wrapAsync.js");
const ExpressError = require("./utils/ExpressError.js");
const {listingSchema, reviewSchema} = require("./schema.js"); // server side error if client doesn't enter any valid value!
const Review = require("./models/review.js");

const MONGO_URL = 'mongodb://127.0.0.1:27017/wanderlust';

main()
 .then(()=>{
   console.log("Connected to DB Successfully")
 })
 .catch((err)=>{
    console.log(err)
 });

async function main() {
    await mongoose.connect(MONGO_URL);

}


app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.urlencoded({extended: true}));
app.use(methodOverride("_method"));
app.engine('ejs', ejsMate); // use ejs-locals for all ejs templates:
app.use(express.static(path.join(__dirname, "public"))); // for public file use

// error handling middleware for listing server side err.
const validateListing = (req, res, next) => {
      let {error} = listingSchema.validate(req.body); // req body se error nikal liya.  
    if(error){
      let errMsg = error.details.map((el)=> el.message).join(",");
      throw new ExpressError(400, errMsg);
    } else { 
      next();
    }
}

const validateReview = (req, res, next) => {
      let {error} = reviewSchema.validate(req.body); // req body se error nikal liya.  
    if(error){
      let errMsg = error.details.map((el)=> el.message).join(",");
      throw new ExpressError(400, errMsg);
    } else { 
      next();
    }
}

 




// review route
//post route

app.post("/listings/:id/reviews", validateReview, wrapAsync(async (req, res)=>{
   let listing = await Listing.findById(req.params.id);
   let newReview = new Review(req.body.review);

   listing.reviews.push(newReview);

   await newReview.save();
   await listing.save();

   console.log("New review saved!!");

   res.redirect(`/listings/${listing._id}`);
}));






// index route checking home 
app.get("/", wrapAsync(async (req, res)=>{  // create a root route using express
    res.send("Hey I'm root route");
})
);
 
// Error show for client side error

app.use((req, res, next) => {
  next(new ExpressError(404, "Page Not Found!!"));
});

// Error handling middleware . custom expresserror handler
app.use((err, req, res, next) => {
  let {statusCode=500, message="Something went Wrong!!"} = err;
  // res.status(statusCode).send(message);
  res.status(statusCode).render("error.ejs", {message})
});


app.listen(8080, ()=>{ // create a server using express.js
    console.log("Serving is running");
});

