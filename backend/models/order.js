const mongoose = require("mongoose");

const statusHistorySchema = new mongoose.Schema({
    status: {
        type: String,
        enum: ["Pending", "Confirmed", "PickedUp", "Delivered", "Declined", "Cancelled"],
        required: true
    },
    updatedBy: {
        type: String,
        enum: ["Farmer", "Shop"],
        required: true
    },
    updatedAt: {
        type: Date,
        default: Date.now
    }
}, { _id: false });

const orderSchema = new mongoose.Schema({
    farmerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Farmer",
        required: true
    },
    shopId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Shop",
        required: true
    },
    productId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Product",
        required: true
    },
    productName: {
        type: String,
        required: true
    },
    quantity: {
        type: Number,
        required: true,
        min: 1,
        validate: Number.isInteger
    },
    unitPrice: {
        type: Number,
        required: true,
        min: 0.01
    },
    status: {
        type: String,
        enum: ["Pending", "Confirmed", "PickedUp", "Delivered", "Declined", "Cancelled"],
        default: "Pending"
    },
    statusHistory: {
        type: [statusHistorySchema],
        default: []
    }
}, { timestamps: true });

module.exports = mongoose.model("Order", orderSchema);
