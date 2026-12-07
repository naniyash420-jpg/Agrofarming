const mongoose = require("mongoose");

const workerSchema = new mongoose.Schema({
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
    workType: {
        type: String,
        required: true
    },
    workerType: {
        type: String,
        enum: ["Individual", "Team"],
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

module.exports = mongoose.model("Worker", workerSchema);