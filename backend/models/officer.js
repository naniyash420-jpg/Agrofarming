const mongoose = require("mongoose");

const officerSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100
    },
    mobile: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        match: /^\d{10}$/
    },
    department: {
        type: String,
        trim: true,
        maxlength: 100,
        default: ""
    },
    password: {
        type: String,
        required: true,
        select: false
    },
    role: {
        type: String,
        enum: ["project-admin", "officer"],
        required: true,
        default: "officer"
    },
    status: {
        type: String,
        enum: ["Pending", "Approved", "Rejected", "Suspended"],
        required: true,
        default: "Pending"
    }
}, { timestamps: true });

officerSchema.index(
    { role: 1 },
    {
        unique: true,
        partialFilterExpression: { role: "project-admin" }
    }
);

module.exports = mongoose.model("Officer", officerSchema);
