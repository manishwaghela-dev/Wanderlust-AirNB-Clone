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