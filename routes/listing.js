const express = require("express");
const router = express.Router();


// index route for all listings as link 

app.get("/listings", 
  wrapAsync(async (req, res) => {
  const allListings = await Listing.find({});
  res.render("listings/index.ejs", {allListings});
  })
);

// create route for creating new list 

app.get("/listings/new", (req, res)=>{
  // const {title, description, price, location, country} = req.body;
  // res.render("listings/newList.ejs", {title, description, price, location, country});
  res.render("listings/new.ejs");
})




// show route when user click the index route link

app.get("/listings/:id",
   wrapAsync(async (req, res)=>{
  let { id } = req.params;
  const listing = await Listing.findById(id).populate("reviews"); // query hai jo listing var me add ki hai and res,render ki help se show ki hai page pe
  res.render("listings/show.ejs", {listing});
})
);

// create route for adding new list into database

app.post(
  "/listings", 
   validateListing, 
   wrapAsync(async (req, res, next) => { 
    // if(!req.body.listing){
    //   throw new ExpressError(400, "Sent Valid data for listing!");
    // }
  // let {title, description, image, price, country, location} = req.body;
  // let listing = req.body.listing; // listing object banake usme sare var store kr liye shorthand for syntax
  const newListings = new Listing(req.body.listing); // parse listing in new lisitngs
  await newListings.save();
  res.redirect("/listings");
   })
);

// Edit route for existing lisitng

app.get("/listings/:id/edit", wrapAsync(async (req, res) => {
  let { id } = req.params;
  const listing = await Listing.findById(id); // query hai jo listing var me add ki hai and res,render ki help se show ki hai page pe
  res.render("listings/edit.ejs", {listing});
})
);

// Update route for edit list 

app.put("/listings/:id", 
   validateListing, validateReview,
   wrapAsync(async (req, res) =>{
  let { id } = req.params;
  await Listing.findByIdAndUpdate(id, { ...req.body.listing }); // deconstructing, listing object ke andar parameters hai jisme hum deconstructing krke para update krr rahe hai new value ke sath
  res.redirect(`/listings/${id}`);
  
})
);

// delete route for delete any list

app.delete("/listings/:id", wrapAsync(async (req, res) => {
  let { id } = req.params;
  let deleteListing = await Listing.findByIdAndDelete(id);
  console.log(deleteListing);
  res.redirect("/listings");

})
);





