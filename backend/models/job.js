const mongoose = require("mongoose");

const jobSchema = new mongoose.Schema({
    farmerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Farmer",
        required: true
    },
    workTitle: {
        type: String,
        required: true
    },
    description: {
        type: String,
        required: true
    },
    village: {
        type: String,
        required: true
    },
    workDate: {
        type: Date,
        required: true
    },
    offeredPrice: {
        type: Number,
        required: true
    },
    workerType: {
        type: String,
        enum: ["Individual", "Team", "Both"],
        required: true
    },
    acceptedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Worker",
        default: null
    },
    rejectedBy: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "Worker"
    }],
    status: {
    type: String,
    enum: ["Open", "Accepted", "Completed"],
    default: "Open"
},
workerResponses: [{
    workerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Worker"
    },
    decision: {
        type: String,
        enum: ["Accepted", "Rejected"]
    },
    respondedAt: {
        type: Date,
        default: Date.now
    }
}]
}, { timestamps: true });

module.exports = mongoose.model("Job", jobSchema);