const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const mongoose = require("mongoose");
const Farmer = require("../models/farmer");
const Job = require("../models/job");
const Order = require("../models/order");
const Product = require("../models/product");
const Shop = require("../models/shop");
const Worker = require("../models/worker");
const Officer = require("../models/officer");
const {
    createAccessToken,
    createSharedAccessToken,
    requireApprovedOfficer
} = require("../officerAuth");

const router = express.Router();
const accountModels = {
    farmers: Farmer,
    workers: Worker,
    shops: Shop
};

function validOfficerDetails(body) {
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const mobile = typeof body?.mobile === "string" ? body.mobile.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const department = typeof body?.department === "string"
        ? body.department.trim()
        : "";

    if (!name || name.length > 100 ||
        !/^\d{10}$/.test(mobile) ||
        password.length < 8 || password.length > 128 ||
        department.length > 100) {
        return null;
    }

    return { name, mobile, password, department };
}

function matchesConfiguredSecret(providedSecret, configuredSecret) {
    if (typeof providedSecret !== "string" ||
        providedSecret.length > 256 ||
        !configuredSecret) return false;
    const providedDigest = crypto.createHash("sha256").update(providedSecret).digest();
    const configuredDigest = crypto.createHash("sha256").update(configuredSecret).digest();
    return crypto.timingSafeEqual(providedDigest, configuredDigest);
}

function officerResponse(officer) {
    return {
        id: officer._id,
        name: officer.name,
        mobile: officer.mobile,
        department: officer.department,
        role: officer.role,
        status: officer.status
    };
}

router.post("/bootstrap-admin", async (req, res) => {
    const bootstrapKey = process.env.OFFICER_BOOTSTRAP_KEY;
    if (!bootstrapKey || bootstrapKey.length < 11 ||
        !process.env.OFFICER_AUTH_SECRET ||
        process.env.OFFICER_AUTH_SECRET.length < 11) {
        return res.status(503).json({
            message: "Project Admin setup needs 11-character OFFICER_BOOTSTRAP_KEY and OFFICER_AUTH_SECRET values in backend/.env."
        });
    }

    if (!matchesConfiguredSecret(req.body?.bootstrapKey, bootstrapKey)) {
        return res.status(401).json({ message: "Invalid one-time setup key." });
    }

    const details = validOfficerDetails(req.body);
    if (!details) {
        return res.status(400).json({
            message: "Enter a name, valid 10-digit mobile number, password of 8–128 characters, and department up to 100 characters."
        });
    }

    try {
        if (Officer.db.readyState !== 1) {
            return res.status(503).json({ message: "Officer setup is unavailable because the database is disconnected." });
        }

        const existingAdmin = await Officer.exists({ role: "project-admin" });
        if (existingAdmin) {
            return res.status(409).json({ message: "Project Admin setup has already been completed." });
        }

        const officer = await Officer.create({
            name: details.name,
            mobile: details.mobile,
            department: details.department,
            password: await bcrypt.hash(details.password, 12),
            role: "project-admin",
            status: "Approved"
        });
        const token = createAccessToken(officer);
        res.status(201).json({
            message: "Project Admin created.",
            token,
            officer: officerResponse(officer)
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: error.keyPattern?.role
                    ? "Project Admin setup has already been completed."
                    : "This mobile number is already registered."
            });
        }
        console.error("OFFICER ADMIN SETUP ERROR:", error.message);
        res.status(500).json({ message: "Unable to create the Project Admin account." });
    }
});

router.post("/register", async (req, res) => {
    res.status(410).json({
        message: "Officer applications are closed. Use the shared Officer access code to sign in."
    });
});

router.post("/login", async (req, res) => {
    const accessCode = typeof req.body?.accessCode === "string"
        ? req.body.accessCode
        : "";
    const configuredAccessCode = process.env.OFFICER_ACCESS_CODE;
    if (!process.env.OFFICER_AUTH_SECRET ||
        process.env.OFFICER_AUTH_SECRET.length < 11 ||
        !configuredAccessCode || configuredAccessCode.length < 11) {
        return res.status(503).json({
            message: "Officer login needs 11-character OFFICER_AUTH_SECRET and OFFICER_ACCESS_CODE values in backend/.env."
        });
    }

    if (!matchesConfiguredSecret(accessCode, configuredAccessCode)) {
        return res.status(401).json({ message: "Invalid shared Officer access code." });
    }

    res.json({
        message: "Officer login successful.",
        token: createSharedAccessToken(),
        officer: {
            id: null,
            name: "Shared Officer",
            role: "officer",
            status: "Approved"
        }
    });
});

router.get("/me", requireApprovedOfficer, (req, res) => {
    res.json({ officer: officerResponse(req.officer) });
});

router.get("/admin/applications", requireApprovedOfficer, async (req, res) => {
    try {
        const applications = await Officer.find({ status: "Pending" })
            .select("-password")
            .sort({ createdAt: 1 });
        res.json({ applications });
    } catch (error) {
        console.error("OFFICER APPLICATION LIST ERROR:", error.message);
        res.status(500).json({ message: "Unable to load Officer applications." });
    }
});

router.patch("/admin/applications/:officerId", requireApprovedOfficer, async (req, res) => {
    const { officerId } = req.params;
    const { status } = req.body || {};
    if (!mongoose.isValidObjectId(officerId) ||
        !["Approved", "Rejected"].includes(status)) {
        return res.status(400).json({ message: "Choose an Officer application and a valid decision." });
    }

    try {
        const officer = await Officer.findOneAndUpdate(
            { _id: officerId, role: "officer", status: "Pending" },
            { $set: { status } },
            { new: true, runValidators: true }
        ).select("-password");
        if (!officer) {
            return res.status(409).json({ message: "This application was already reviewed or no longer exists." });
        }
        res.json({ message: `Officer application ${status.toLowerCase()}.`, officer: officerResponse(officer) });
    } catch (error) {
        console.error("OFFICER APPLICATION REVIEW ERROR:", error.message);
        res.status(500).json({ message: "Unable to review this Officer application." });
    }
});

router.patch("/admin/officers/:officerId/status", requireApprovedOfficer, async (req, res) => {
    const { officerId } = req.params;
    const { status } = req.body || {};
    if (!mongoose.isValidObjectId(officerId) ||
        !["Approved", "Suspended"].includes(status)) {
        return res.status(400).json({ message: "Choose an Officer and a valid account status." });
    }
    if (String(req.officer._id) === officerId) {
        return res.status(400).json({ message: "You cannot change your own Officer access." });
    }

    try {
        const officer = await Officer.findOneAndUpdate(
            { _id: officerId, role: "officer", status: { $in: ["Approved", "Suspended"] } },
            { $set: { status } },
            { new: true, runValidators: true }
        ).select("-password");
        if (!officer) {
            return res.status(404).json({ message: "Approved Officer account not found." });
        }
        res.json({ message: `Officer account ${status.toLowerCase()}.`, officer: officerResponse(officer) });
    } catch (error) {
        console.error("OFFICER STATUS UPDATE ERROR:", error.message);
        res.status(500).json({ message: "Unable to update this Officer account." });
    }
});

router.get("/admin/records", requireApprovedOfficer, async (req, res) => {
    try {
        const [farmers, workers, shops, jobs, orders, products, officers] = await Promise.all([
            Farmer.find().select("-password").sort({ createdAt: -1 }).lean(),
            Worker.find().select("-password").sort({ createdAt: -1 }).lean(),
            Shop.find().select("-password").sort({ createdAt: -1 }).lean(),
            Job.find()
                .populate("farmerId", "name mobile village")
                .populate("acceptedBy", "name mobile")
                .sort({ createdAt: -1 })
                .lean(),
            Order.find()
                .populate("farmerId", "name mobile village")
                .populate("shopId", "shopName mobile village")
                .populate("productId", "name price stock")
                .sort({ createdAt: -1 })
                .lean(),
            Product.find()
                .populate("shopId", "shopName mobile village")
                .sort({ createdAt: -1 })
                .lean(),
            Officer.find().select("-password").sort({ createdAt: -1 }).lean()
        ]);
        res.json({
            farmers,
            workers,
            shops,
            jobs,
            orders,
            products,
            officers,
            diagnoses: {
                stored: false,
                message: "Crop Doctor assessments are not stored by the application."
            }
        });
    } catch (error) {
        console.error("OFFICER RECORDS ERROR:", error.message);
        res.status(500).json({ message: "Unable to load application records." });
    }
});

router.patch("/admin/accounts/:accountType/:accountId/status", requireApprovedOfficer, async (req, res) => {
    const { accountType, accountId } = req.params;
    const { status } = req.body || {};
    if (!Object.prototype.hasOwnProperty.call(accountModels, accountType) ||
        !mongoose.isValidObjectId(accountId) ||
        !["Active", "Suspended"].includes(status)) {
        return res.status(400).json({ message: "Choose a valid account and status." });
    }

    try {
        const account = await accountModels[accountType]
            .findByIdAndUpdate(
                accountId,
                { $set: { accountStatus: status } },
                { new: true, runValidators: true }
            )
            .select("-password")
            .lean();
        if (!account) {
            return res.status(404).json({ message: "Account not found." });
        }
        res.json({ message: `Account ${status.toLowerCase()}.`, account });
    } catch (error) {
        console.error("OFFICER ACCOUNT UPDATE ERROR:", error.message);
        res.status(500).json({ message: "Unable to update this account." });
    }
});

module.exports = router;
