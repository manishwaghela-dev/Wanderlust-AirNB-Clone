const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const plmPkg = require("passport-local-mongoose");
const passportLocalMongoose = plmPkg.default || plmPkg;

const userSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    fullName: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true }
);

userSchema.plugin(passportLocalMongoose);

module.exports = mongoose.model("User", userSchema);
