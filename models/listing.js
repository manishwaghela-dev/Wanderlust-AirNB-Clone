const mongoose = require("mongoose");
const schema = mongoose.Schema;

const listingSchema = new schema({
   title: {
    type: String,
    required: true,
   },
   description: String,
   image: {
     url:{
      type: String,
      default: 
     "https://www.google.com/url?sa=i&url=https%3A%2F%2Funsplash.com%2Fs%2Fphotos%2Ftropical-beach&psig=AOvVaw0XGRJJ1UVz_wPrxr-8gMvp&ust=1762171194422000&source=images&cd=vfe&opi=89978449&ved=0CBIQjRxqFwoTCJDfjLS105ADFQAAAAAdAAAAABAE",
     set: (v) => v === ""? "https://www.google.com/url?sa=i&url=https%3A%2F%2Funsplash.com%2Fs%2Fphotos%2Ftropical-beach&psig=AOvVaw0XGRJJ1UVz_wPrxr-8gMvp&ust=1762171194422000&source=images&cd=vfe&opi=89978449&ved=0CBIQjRxqFwoTCJDfjLS105ADFQAAAAAdAAAAABAE" 
     : v,
     },
     filename: {
      type:String,
     },
   },
     
   price: Number,
   location: String,
   country: String,

   reviews: [
    {
      type: schema.Types.ObjectId,
     ref: "Review",
    },

   ],


});

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;