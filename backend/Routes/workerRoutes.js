const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const Worker = require("../models/worker");

const router = express.Router();
const passwordResetCodes = new Map();

router.post("/forgot-password", async (req, res) => {
    try {
        const mobile = String(req.body?.mobile || "").trim();
        if (!/^\d{10}$/.test(mobile)) {
            return res.status(400).json({ message: "Enter a valid 10-digit mobile number" });
        }
        if (Worker.db.readyState !== 1) {
            return res.status(503).json({ message: "Password reset is temporarily unavailable" });
        }
        const worker = await Worker.findOne({ mobile });
        if (!worker) {
            return res.status(404).json({ message: "No worker account found for this mobile number" });
        }
        const code = String(crypto.randomInt(100000, 1000000));
        passwordResetCodes.set(mobile, { code, expiresAt: Date.now() + 10 * 60 * 1000 });
        res.json({ message: "Recovery code generated", code });
    } catch (error) {
        console.error("WORKER FORGOT PASSWORD ERROR:", error);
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
        const worker = await Worker.findOne({ mobile });
        if (!worker) {
            passwordResetCodes.delete(mobile);
            return res.status(404).json({ message: "Worker account not found" });
        }
        worker.password = await bcrypt.hash(password, 12);
        await worker.save();
        passwordResetCodes.delete(mobile);
        res.json({ message: "Worker password reset successfully" });
    } catch (error) {
        console.error("WORKER RESET PASSWORD ERROR:", error);
        res.status(500).json({ message: "Unable to reset password" });
    }
});

// Worker Registration
router.post("/register", async (req, res) => {
    try {
        const {
            name,
            mobile,
            village,
            workType,
            workerType,
            password
        } = req.body;

        if (!name || !mobile || !village || !workType ||
            !workerType || !password) {
            return res.status(400).json({
                message: "Please fill all fields"
            });
        }

        if (!["Individual", "Team"].includes(workerType)) {
            return res.status(400).json({
                message: "Invalid worker type"
            });
        }

        const existingWorker = await Worker.findOne({ mobile });

        if (existingWorker) {
            return res.status(409).json({
                message: "Mobile number already registered"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const worker = new Worker({
            name,
            mobile,
            village,
            workType,
            workerType,
            password: hashedPassword
        });

        await worker.save();

        res.status(201).json({
            message: "Worker registered successfully"
        });

    } catch (error) {
        res.status(500).json({
            message: "Worker registration failed"
        });
    }
});
// Worker Login
router.post("/login", async (req, res) => {
    try {
        const { mobile, password } = req.body || {};

        if (!mobile || !password) {
            return res.status(400).json({
                message: "Please enter mobile number and password"
            });
        }

        if (Worker.db.readyState !== 1) {
            return res.status(503).json({
                message: "Login is temporarily unavailable because the database is disconnected"
            });
        }

        const worker = await Worker.findOne({ mobile });

        if (!worker) {
            return res.status(401).json({
                message: "Invalid mobile number or password"
            });
        }

        const isMatch = await bcrypt.compare(password, worker.password);

        if (!isMatch) {
            return res.status(401).json({
                message: "Invalid mobile number or password"
            });
        }

        if (worker.accountStatus === "Suspended") {
            return res.status(403).json({
                message: "This account is suspended. Contact AgroFarming support."
            });
        }

        res.json({
            message: "Worker login successful",
            worker: {
                id: worker._id,
                name: worker.name,
                mobile: worker.mobile,
                workerType: worker.workerType
            }
        });

    } catch (error) {
        console.error("WORKER LOGIN ERROR:", error);
        const databaseUnavailable =
            Worker.db.readyState !== 1 ||
            error.name === "MongooseServerSelectionError";

        res.status(databaseUnavailable ? 503 : 500).json({
            message: databaseUnavailable
                ? "Login is temporarily unavailable because the database cannot be reached"
                : "Login failed"
        });
    }
});
module.exports = router;