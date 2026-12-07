const mongoose = require("mongoose");

const shopSchema = new mongoose.Schema({
    shopName: {
        type: String,
        required: true,
        trim: true
    },
    ownerName: {
        type: String,
        required: true,
        trim: true
    },
    mobile: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    village: {
        type: String,
        required: true,
        trim: true
    },
    address: {
        type: String,
        required: true,
        trim: true
    },
    latitude: {
        type: Number,
        min: -90,
        max: 90
    },
    longitude: {
        type: Number,
        min: -180,
        max: 180
    },
    sameDayDelivery: {
        type: Boolean,
        default: true,
        required: true
    },
    password: {
        type: String,
        required: true
    },
    accountStatus: {
        type: String,
        enum: ["Active", "Suspended"],
        default: "Active",
        required: true
    }
}, { timestamps: true });

module.exports = mongoose.model("Shop", shopSchema);
