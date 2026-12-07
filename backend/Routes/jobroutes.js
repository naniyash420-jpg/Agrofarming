const express = require("express");
const Job = require("../models/job");
const Farmer = require("../models/farmer");
const Worker = require("../models/worker");
const mongoose = require("mongoose");

const router = express.Router();

// Farmer posts a new agricultural job
router.post("/create", async (req, res) => {
    try {
        const {
            farmerId,
            workTitle,
            description,
            village,
            workDate,
            offeredPrice,
            workerType
        } = req.body || {};

        const title = typeof workTitle === "string" ? workTitle.trim() : "";
        const workDescription = typeof description === "string"
            ? description.trim()
            : "";
        const jobVillage = typeof village === "string" ? village.trim() : "";

        if (!farmerId || !title || !workDescription || !jobVillage || !workDate ||
            offeredPrice == null || !workerType) {
            return res.status(400).json({
                message: "Please fill all fields"
            });
        }

        const parsedWorkDate = typeof workDate === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(workDate)
            ? new Date(`${workDate}T00:00:00.000Z`)
            : null;

        if (!parsedWorkDate || Number.isNaN(parsedWorkDate.getTime()) ||
            parsedWorkDate.toISOString().slice(0, 10) !== workDate) {
            return res.status(400).json({
                message: "Please enter a valid work date"
            });
        }

        if (!mongoose.isValidObjectId(farmerId)) {
            return res.status(400).json({
                message: "Invalid farmer"
            });
        }

        const price = Number(offeredPrice);
        if (!Number.isFinite(price) || price <= 0) {
            return res.status(400).json({
                message: "Offered price must be greater than zero"
            });
        }

        if (!["Individual", "Team", "Both"].includes(workerType)) {
            return res.status(400).json({
                message: "Invalid worker type"
            });
        }

        const farmerExists = await Farmer.exists({
            _id: farmerId,
            accountStatus: { $ne: "Suspended" }
        });
        if (!farmerExists) {
            return res.status(404).json({
                message: "Farmer not found"
            });
        }

        const job = new Job({
            farmerId,
            workTitle: title,
            description: workDescription,
            village: jobVillage,
            workDate: parsedWorkDate,
            offeredPrice: price,
            workerType
        });

        await job.save();

        res.status(201).json({
            message: "Agricultural job posted successfully",
            job
        });

    } catch (error) {
        console.error("JOB ERROR:", error.message);
        res.status(500).json({
            message: "Unable to post job"
        });
    }
});

// Get all available jobs
router.get("/all", async (req, res) => {
    try {
        if (Job.db.readyState !== 1) {
            return res.status(503).json({
                message: "Jobs are temporarily unavailable because the database is disconnected"
            });
        }

        const filter = {
            status: "Open",
            farmerId: {
                $in: await Farmer.distinct("_id", {
                    accountStatus: { $ne: "Suspended" }
                })
            }
        };
        const workerId = req.query.workerId;

        if (workerId) {
            if (!mongoose.isValidObjectId(workerId)) {
                return res.status(400).json({
                    message: "Invalid worker"
                });
            }

            const worker = await Worker.findById(workerId).select("workerType");
            if (!worker) {
                return res.status(404).json({
                    message: "Worker not found"
                });
            }

            filter.rejectedBy = { $ne: worker._id };
            filter.$or = [
                { workerType: worker.workerType },
                { workerType: "Both" }
            ];
        }

        const jobs = await Job.find(filter)
            .sort({ createdAt: -1 });

        res.json(jobs);

    } catch (error) {
        console.error("JOB FETCH ERROR:", error.message);
        res.status(500).json({
            message: "Unable to fetch jobs"
        });
    }
});

// Get jobs posted by one farmer
router.get("/farmer/:farmerId", async (req, res) => {
    try {
        const { farmerId } = req.params;
        if (!mongoose.isValidObjectId(farmerId)) {
            return res.status(400).json({
                message: "Invalid farmer"
            });
        }

        const farmerExists = await Farmer.exists({ _id: farmerId });
        if (!farmerExists) {
            return res.status(404).json({
                message: "Farmer not found"
            });
        }

        const jobs = await Job.find({ farmerId })
            .populate({
                path: "acceptedBy",
                select: "name mobile"
            })
            .sort({ createdAt: -1 });

        res.json(jobs);
    } catch (error) {
        console.error("FARMER JOB FETCH ERROR:", error.message);
        res.status(500).json({
            message: "Unable to fetch farmer requests"
        });
    }
});

// Accept an open job for the logged-in worker
router.post("/:jobId/accept", async (req, res) => {
    try {
        const { jobId } = req.params;
        const { workerId } = req.body || {};

        if (!mongoose.isValidObjectId(jobId) ||
            !mongoose.isValidObjectId(workerId)) {
            return res.status(400).json({
                message: "Invalid job or worker"
            });
        }

        const workerExists = await Worker.exists({
            _id: workerId,
            accountStatus: { $ne: "Suspended" }
        });
        if (!workerExists) {
            return res.status(404).json({
                message: "Worker not found"
            });
        }

        const job = await Job.findOneAndUpdate(
            {
                _id: jobId,
                status: "Open",
                rejectedBy: { $ne: workerId }
            },
            {
                $set: {
                    status: "Accepted",
                    acceptedBy: workerId
                }
            },
            { new: true, runValidators: true }
        );

        if (!job) {
            return res.status(409).json({
                message: "This job is no longer available"
            });
        }

        res.json({
            message: "Job accepted successfully",
            job
        });
    } catch (error) {
        console.error("JOB ACCEPT ERROR:", error.message);
        res.status(500).json({
            message: "Unable to accept job"
        });
    }
});

// Hide an open job from this worker without closing it for others
router.post("/:jobId/reject", async (req, res) => {
    try {
        const { jobId } = req.params;
        const { workerId } = req.body || {};

        if (!mongoose.isValidObjectId(jobId) ||
            !mongoose.isValidObjectId(workerId)) {
            return res.status(400).json({
                message: "Invalid job or worker"
            });
        }

        const workerExists = await Worker.exists({
            _id: workerId,
            accountStatus: { $ne: "Suspended" }
        });
        if (!workerExists) {
            return res.status(404).json({
                message: "Worker not found"
            });
        }

        const job = await Job.findOneAndUpdate(
            { _id: jobId, status: "Open" },
            { $addToSet: { rejectedBy: workerId } },
            { new: true, runValidators: true }
        );

        if (!job) {
            return res.status(409).json({
                message: "This job is no longer available"
            });
        }

        res.json({
            message: "Job hidden from your list",
            job
        });
    } catch (error) {
        console.error("JOB REJECT ERROR:", error.message);
        res.status(500).json({
            message: "Unable to reject job"
        });
    }
});

module.exports = router;