const joi = require('joi');

 module.exports.listingSchema = joi.object({
    lisitng: joi.object({
        title: joi.string().required(),
        description: joi.string().required(),
        country: joi.string().required(),
        price: joi.number().required().min(0),
        location: joi.string().required(),
        image: joi.string().required().allow("", null)
    }).required()
}); 

module.exports.reviewSchema = joi.object({
    review: joi.object({
        rating: joi.number().required().min(1).max(5),
        comment: joi.string().required(),
   }).required()
})