const mongoose = require("mongoose");

const farmerSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    mobile: {
        type: String,
        required: true,
        unique: true
    },
    village: {
        type: String,
        required: true
    },
    landArea: {
        type: String,
        required: true
    },
    cropType: {
        type: String,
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
});

module.exports = mongoose.model("Farmer", farmerSchema);