const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { MongoMemoryServer } = require("mongodb-memory-server");

require("dotenv").config({ path: path.join(__dirname, ".env") });

const app = express();
const frontendRoot = path.resolve(__dirname, "..");
const frontendPages = new Set(
    fs.readdirSync(frontendRoot, { withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith(".html"))
        .map(entry => entry.name)
);

app.use(cors());
app.use(express.json({ limit: "5mb" }));
const farmerRoutes = require("./Routes/farmerRoutes");
const workerRoutes = require("./Routes/workerRoutes");
const jobRoutes = require("./Routes/jobroutes");
const shopRoutes = require("./Routes/shopRoutes");
const orderRoutes = require("./Routes/orderRoutes");
const cropDoctorRoutes = require("./Routes/cropDoctorRoutes");
const officerRoutes = require("./Routes/officerRoutes");
app.use("/api/farmers", farmerRoutes); 
app.use("/api/workers", workerRoutes); 
app.use("/api/jobs", jobRoutes); 
app.use("/api/shops", shopRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/crop-doctor", cropDoctorRoutes);
app.use("/api/officers", officerRoutes);

app.get("/api/mandi/prices", async (req, res) => {
    const commodity = String(req.query.commodity || "Wheat").trim();
    const state = String(req.query.state || "").trim();
    const apiKey = process.env.DATA_GOV_API_KEY;
    const pricePerKg = new Set([
        "Potato", "Onion", "Tomato", "Brinjal", "Cabbage", "Cauliflower",
        "Mango", "Banana", "Apple", "Orange", "Grapes", "Papaya"
    ]).has(commodity);

    if (!apiKey) {
        return res.status(503).json({
            message: "Live mandi prices are not configured. Add DATA_GOV_API_KEY to backend/.env and restart the backend."
        });
    }

    try {
        const params = new URLSearchParams({
            "api-key": apiKey,
            format: "json",
            limit: "500",
            "filters[commodity]": commodity
        });
        if (state) params.set("filters[state]", state);

        const response = await fetch(
            `https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070?${params}`,
            { signal: AbortSignal.timeout(15000) }
        );
        if (response.status === 403) {
            console.error("MANDI PRICE ERROR: data.gov.in rejected the configured API key.");
            return res.status(502).json({
                message: "data.gov.in rejected this API key. Replace DATA_GOV_API_KEY with an active key authorized by data.gov.in, then restart the backend."
            });
        }
        if (!response.ok) throw new Error(`Data.gov returned HTTP ${response.status}`);

        const payload = await response.json();
        const records = Array.isArray(payload.records) ? payload.records : [];
        if (!records.length) {
            return res.status(404).json({
                message: "No mandi price records found for the selected filters."
            });
        }

        const history = records
            .map(record => ({
                date: record.arrival_date || record.date || record.arrivaldate || "",
                modalPrice: Number((Number(record.modal_price || record.modalprice || record.modal || 0) /
                    (pricePerKg ? 100 : 1)).toFixed(2)),
                minPrice: Number(record.min_price || record.minprice || 0),
                maxPrice: Number(record.max_price || record.maxprice || 0),
                market: record.market || record.market_name || "",
                district: record.district || "",
                state: record.state || ""
            }))
            .filter(record => record.date && record.modalPrice > 0)
            .sort((a, b) => a.date.localeCompare(b.date));

        res.set("Cache-Control", "public, max-age=300");
        res.json({
            source: "Agmarknet via data.gov.in",
            live: true,
            unit: pricePerKg ? "kg" : "quintal",
            updatedAt: new Date().toISOString(),
            commodity,
            state: state || "All States",
            current: history[history.length - 1],
            history: history.slice(-30)
        });
    } catch (error) {
        console.error("MANDI PRICE ERROR:", error.message);
        res.status(502).json({
            message: "Unable to reach the live mandi price service. Please try again."
        });
    }
});

// Serve the website home page
app.get("/", (req, res) => {
    res.sendFile(path.join(frontendRoot, "index.html"));
});

app.get("/health", (req, res) => {
    const databaseConnected = mongoose.connection.readyState === 1;
    res.status(databaseConnected ? 200 : 503).json({
        backend: "running",
        database: databaseConnected ? "connected" : "disconnected"
    });
});

app.use("/assets", express.static(path.join(frontendRoot, "assets"), {
    dotfiles: "deny",
    index: false
}));

app.get("/:file", (req, res, next) => {
    const requestedFile = req.params.file;
    const fileName = requestedFile === "styles.css" ? "style.css" : requestedFile;
    const isPublicFile = frontendPages.has(fileName) ||
        ["style.css", "i18n.js", "api-base.js"].includes(fileName);

    if (!isPublicFile) {
        return next();
    }

    res.sendFile(path.join(frontendRoot, fileName), error => {
        if (error && !res.headersSent) {
            next(error);
        }
    });
});

const connectDB = async () => {
    if (process.env.NODE_ENV === "production") {
        const mongoUri = process.env.MONGO_URI?.trim();
        if (!mongoUri) {
            throw new Error("MONGO_URI is required when NODE_ENV is production.");
        }

        await mongoose.connect(mongoUri, {
            serverSelectionTimeoutMS: 10000
        });

        console.log("MongoDB connected using MONGO_URI");
        return null;
    }

    const dataDirectory = path.join(
        process.env.LOCALAPPDATA || os.homedir(),
        "AgroFarming",
        "mongodb"
    );

    fs.mkdirSync(dataDirectory, { recursive: true });

    const mongoServer = await MongoMemoryServer.create({
        instance: {
            dbPath: dataDirectory,
            storageEngine: "wiredTiger"
        }
    });

    await mongoose.connect(mongoServer.getUri("AgroFarming"), {
        serverSelectionTimeoutMS: 5000
    });

    console.log(`Local MongoDB connected; data directory: ${dataDirectory}`);
    return mongoServer;
};

const PORT = process.env.PORT || 5000;

const startServer = async () => {
    let mongoServer;
    try {
        mongoServer = await connectDB();
    } catch (error) {
        console.error("Database startup error:", error.message);
        if (mongoServer) {
            await mongoServer.stop();
        }
        process.exitCode = 1;
        return;
    }

    const server = app.listen(PORT, () => {
        console.log(`AgroFarming server running on port ${PORT}`);
    });

    const shutdown = async () => {
        server.close();
        await mongoose.disconnect();
        if (mongoServer) {
            await mongoServer.stop();
        }
    };

    process.once("SIGINT", () => {
        shutdown().catch(error => {
            console.error("Backend shutdown error:", error.message);
            process.exitCode = 1;
        });
    });

    process.once("SIGTERM", () => {
        shutdown().catch(error => {
            console.error("Backend shutdown error:", error.message);
            process.exitCode = 1;
        });
    });
};

startServer();