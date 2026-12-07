const express = require("express");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const crypto = require("crypto");
const Farmer = require("../models/farmer");

const router = express.Router();
const passwordResetCodes = new Map();

router.post("/forgot-password", async (req, res) => {
    try {
        const mobile = String(req.body?.mobile || "").trim();
        if (!/^\d{10}$/.test(mobile)) {
            return res.status(400).json({ message: "Enter a valid 10-digit mobile number" });
        }
        if (Farmer.db.readyState !== 1) {
            return res.status(503).json({ message: "Password reset is temporarily unavailable" });
        }

        const farmer = await Farmer.findOne({ mobile });
        if (!farmer) {
            return res.status(404).json({ message: "No farmer account found for this mobile number" });
        }

        const code = String(crypto.randomInt(100000, 1000000));
        passwordResetCodes.set(mobile, { code, expiresAt: Date.now() + 10 * 60 * 1000 });
        res.json({ message: "Recovery code generated", code });
    } catch (error) {
        console.error("FARMER FORGOT PASSWORD ERROR:", error);
        res.status(500).json({ message: "Unable to generate a recovery code" });
    }
});

router.post("/reset-password", async (req, res) => {
    try {
        const mobile = String(req.body?.mobile || "").trim();
        const code = String(req.body?.code || "").trim();
        const password = String(req.body?.password || "");

        if (!/^\d{10}$/.test(mobile) || !/^\d{6}$/.test(code)) {
            return res.status(400).json({ message: "Enter a valid mobile number and 6-digit code" });
        }
        if (password.length < 6) {
            return res.status(400).json({ message: "Password must be at least 6 characters" });
        }

        const reset = passwordResetCodes.get(mobile);
        if (!reset || reset.code !== code || reset.expiresAt < Date.now()) {
            passwordResetCodes.delete(mobile);
            return res.status(400).json({ message: "Recovery code is invalid or expired" });
        }

        const farmer = await Farmer.findOne({ mobile });
        if (!farmer) {
            passwordResetCodes.delete(mobile);
            return res.status(404).json({ message: "Farmer account not found" });
        }

        farmer.password = await bcrypt.hash(password, 12);
        await farmer.save();
        passwordResetCodes.delete(mobile);
        res.json({ message: "Farmer password reset successfully" });
    } catch (error) {
        console.error("FARMER RESET PASSWORD ERROR:", error);
        res.status(500).json({ message: "Unable to reset password" });
    }
});

router.get("/:farmerId", async (req, res) => {
    try {
        const { farmerId } = req.params;
        if (!mongoose.isValidObjectId(farmerId)) {
            return res.status(400).json({ message: "Invalid farmer" });
        }

        const farmer = await Farmer.findById(farmerId).select("name village");
        if (!farmer) {
            return res.status(404).json({ message: "Farmer not found" });
        }

        res.json({
            id: farmer._id,
            name: farmer.name,
            village: farmer.village
        });
    } catch (error) {
        console.error("FARMER PROFILE FETCH ERROR:", error.message);
        res.status(500).json({ message: "Unable to load farmer profile" });
    }
});

// Farmer Registration
router.post("/register", async (req, res) => {
    try {
        const {
            name,
            mobile,
            village,
            landArea,
            cropType,
            password
        } = req.body || {};

        if (!name || !mobile || !village || !landArea || !cropType || !password) {
            return res.status(400).json({
                message: "Please fill all fields"
            });
        }

        if (Farmer.db.readyState !== 1) {
            return res.status(503).json({
                message: "Registration is temporarily unavailable because the database is disconnected"
            });
        }

        const existingFarmer = await Farmer.findOne({ mobile });

        if (existingFarmer) {
            return res.status(409).json({
                message: "Mobile number already registered"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const farmer = new Farmer({
            name,
            mobile,
            village,
            landArea,
            cropType,
            password: hashedPassword
        });

        await farmer.save();

        res.status(201).json({
            message: "Farmer registered successfully"
        });
} catch (error) {
    console.error("Farmer Registration Error:", error);

    const databaseUnavailable =
        Farmer.db.readyState !== 1 ||
        error.name === "MongooseServerSelectionError";

    res.status(error.code === 11000 ? 409 : databaseUnavailable ? 503 : 500).json({
        message: error.code === 11000
            ? "Mobile number already registered"
            : databaseUnavailable
                ? "Registration is temporarily unavailable because the database cannot be reached"
                : "Registration failed"
    });
}
});
// Farmer Login
router.post("/login", async (req, res) => {
    try {
        const { mobile, password } = req.body || {};

        if (!mobile || !password) {
            return res.status(400).json({
                message: "Please enter mobile number and password"
            });
        }

        if (Farmer.db.readyState !== 1) {
            return res.status(503).json({
                message: "Login is temporarily unavailable because the database is disconnected"
            });
        }

        const farmer = await Farmer.findOne({ mobile });

        if (!farmer) {
            return res.status(401).json({
                message: "Invalid mobile number or password"
            });
        }

        const isMatch = await bcrypt.compare(password, farmer.password);

        if (!isMatch) {
            return res.status(401).json({
                message: "Invalid mobile number or password"
            });
        }

        if (farmer.accountStatus === "Suspended") {
            return res.status(403).json({
                message: "This account is suspended. Contact AgroFarming support."
            });
        }

        res.json({
            message: "Farmer login successful",
            farmer: {
                id: farmer._id,
                name: farmer.name,
                mobile: farmer.mobile
            }
        });

    } catch (error) {
        console.error("FARMER LOGIN ERROR:", error);
        const databaseUnavailable =
            Farmer.db.readyState !== 1 ||
            error.name === "MongooseServerSelectionError";

        res.status(databaseUnavailable ? 503 : 500).json({
            message: databaseUnavailable
                ? "Login is temporarily unavailable because the database cannot be reached"
                : "Login failed"
        });
    }
});

module.exports = router;