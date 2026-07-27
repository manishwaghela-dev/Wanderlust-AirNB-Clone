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
const {listingSchema} = require("./schema.js"); // server side error if client doesn't enter any value!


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
app.use(express.static(path.join(__dirname, "public"))); // for public filr use

// error handling middleware
const validateListing = (req, res, next) => {
      let {error} = listingSchema.validate(req.body); // req body se error nikal liya.  
    if(error){
      let errMsg = error.details.map((el)=> el.message).join(",");
      throw new ExpressError(400, errMsg);
    } else { 
      next();
    }
}

 

// delete route for delete any list

app.delete("/listings/:id", wrapAsync(async (req, res) => {
  let { id } = req.params;
  let deleteListing = await Listing.findByIdAndDelete(id);
  console.log(deleteListing);
  res.redirect("/listings");

})
);


// Update route for edit list 

app.put("/listings/:id", 
   validateListing,
   wrapAsync(async (req, res) =>{
  let { id } = req.params;
  await Listing.findByIdAndUpdate(id, { ...req.body.listing }); // deconstructing, listing object ke andar parameters hai jisme hum deconstructing krke para update krr rahe hai new value ke sath
  res.redirect(`/listings/${id}`);
  
})
);

// Edit route for existing lisitng

app.get("/listings/:id/edit", wrapAsync(async (req, res) => {
  let { id } = req.params;
  const listing = await Listing.findById(id); // query hai jo listing var me add ki hai and res,render ki help se show ki hai page pe
  res.render("listings/edit.ejs", {listing});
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
  const listing = await Listing.findById(id); // query hai jo listing var me add ki hai and res,render ki help se show ki hai page pe
  res.render("listings/show.ejs", {listing});
})
);

// index route for all listings as link 

app.get("/listings", 
  wrapAsync(async (req, res) => {
  const allListings = await Listing.find({});
  res.render("listings/index.ejs", {allListings});
  })
);

// app.get("/testListing", async (req, res)=>{
//     let sampleListing = new Listing({
//         title: "Ski Chalet in Aspen",
//     description:
//       "Hit the slopes in style with this luxurious ski chalet in the world-famous Aspen ski resort.",
//     image: {
//       filename: "listingimage",
//       url: "https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTh8fGxha2V8ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
//     },
//     price: 4000,
//     location: "Aspen",
//     country: "United States",    
//     });

//     await sampleListing.save();
//     console.log("sample was saved");
//     res.send("successfull testing");

// });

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

