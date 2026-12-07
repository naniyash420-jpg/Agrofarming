const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const mongoose = require("mongoose");
const Shop = require("../models/shop");
const Product = require("../models/product");

const router = express.Router();
const passwordResetCodes = new Map();
const DELIVERY_RADIUS_KM = 100;

router.post("/forgot-password", async (req, res) => {
    try {
        const mobile = String(req.body?.mobile || "").trim();
        if (!/^\d{10}$/.test(mobile)) {
            return res.status(400).json({ message: "Enter a valid 10-digit mobile number" });
        }
        if (Shop.db.readyState !== 1) {
            return res.status(503).json({ message: "Password reset is temporarily unavailable" });
        }
        const shop = await Shop.findOne({ mobile });
        if (!shop) {
            return res.status(404).json({ message: "No shop account found for this mobile number" });
        }
        const code = String(crypto.randomInt(100000, 1000000));
        passwordResetCodes.set(mobile, { code, expiresAt: Date.now() + 10 * 60 * 1000 });
        res.json({ message: "Recovery code generated", code });
    } catch (error) {
        console.error("SHOP FORGOT PASSWORD ERROR:", error);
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
        const shop = await Shop.findOne({ mobile });
        if (!shop) {
            passwordResetCodes.delete(mobile);
            return res.status(404).json({ message: "Shop account not found" });
        }
        shop.password = await bcrypt.hash(password, 12);
        await shop.save();
        passwordResetCodes.delete(mobile);
        res.json({ message: "Shop password reset successfully" });
    } catch (error) {
        console.error("SHOP RESET PASSWORD ERROR:", error);
        res.status(500).json({ message: "Unable to reset password" });
    }
});

function distanceInKilometers(latitude1, longitude1, latitude2, longitude2) {
    const radians = degrees => degrees * Math.PI / 180;
    const latitudeDelta = radians(latitude2 - latitude1);
    const longitudeDelta = radians(longitude2 - longitude1);
    const haversine = Math.sin(latitudeDelta / 2) ** 2 +
        Math.cos(radians(latitude1)) * Math.cos(radians(latitude2)) *
        Math.sin(longitudeDelta / 2) ** 2;

    return 6371 * 2 * Math.atan2(
        Math.sqrt(haversine),
        Math.sqrt(1 - haversine)
    );
}

router.post("/register", async (req, res) => {
    try {
        const {
            shopName,
            ownerName,
            mobile,
            village,
            address,
            password,
            sameDayDelivery,
            latitude,
            longitude
        } = req.body || {};

        const details = {
            shopName: typeof shopName === "string" ? shopName.trim() : "",
            ownerName: typeof ownerName === "string" ? ownerName.trim() : "",
            mobile: typeof mobile === "string" ? mobile.trim() : "",
            village: typeof village === "string" ? village.trim() : "",
            address: typeof address === "string" ? address.trim() : ""
        };

        if (!details.shopName || !details.ownerName || !details.mobile ||
            !details.village || !details.address || !password) {
            return res.status(400).json({ message: "Please fill all fields" });
        }

        if (!/^\d{10}$/.test(details.mobile)) {
            return res.status(400).json({
                message: "Enter a valid 10-digit mobile number"
            });
        }

        if (typeof password !== "string" || password.length < 6) {
            return res.status(400).json({
                message: "Password must be at least 6 characters"
            });
        }

        if (sameDayDelivery !== true) {
            return res.status(400).json({
                message: "Confirm that your shop offers same-day delivery"
            });
        }

        const hasLatitude = latitude !== undefined && latitude !== null && latitude !== "";
        const hasLongitude = longitude !== undefined && longitude !== null && longitude !== "";
        if (hasLatitude !== hasLongitude) {
            return res.status(400).json({
                message: "Provide both GPS coordinates or leave both blank"
            });
        }

        let location = {};
        if (hasLatitude) {
            const parsedLatitude = Number(latitude);
            const parsedLongitude = Number(longitude);
            if (!Number.isFinite(parsedLatitude) || parsedLatitude < -90 ||
                parsedLatitude > 90 || !Number.isFinite(parsedLongitude) ||
                parsedLongitude < -180 || parsedLongitude > 180) {
                return res.status(400).json({
                    message: "Enter valid GPS coordinates"
                });
            }
            location = {
                latitude: parsedLatitude,
                longitude: parsedLongitude
            };
        }

        const existingShop = await Shop.findOne({ mobile: details.mobile });
        if (existingShop) {
            return res.status(409).json({
                message: "Mobile number already registered to a shop"
            });
        }

        const shop = new Shop({
            ...details,
            ...location,
            sameDayDelivery: true,
            password: await bcrypt.hash(password, 12)
        });
        await shop.save();

        res.status(201).json({
            message: "Shop registered successfully. You can now sign in.",
            shop: {
                id: shop._id,
                shopName: shop.shopName
            }
        });
    } catch (error) {
        console.error("SHOP REGISTRATION ERROR:", error.message);
        res.status(error.code === 11000 ? 409 : 500).json({
            message: error.code === 11000
                ? "Mobile number already registered to a shop"
                : "Shop registration failed"
        });
    }
});

router.post("/login", async (req, res) => {
    try {
        const { mobile, password } = req.body || {};
        if (!mobile || !password) {
            return res.status(400).json({
                message: "Please enter your mobile number and password"
            });
        }

        const shop = await Shop.findOne({ mobile: String(mobile).trim() });
        if (!shop || !(await bcrypt.compare(password, shop.password))) {
            return res.status(401).json({
                message: "Invalid mobile number or password"
            });
        }

        if (shop.accountStatus === "Suspended") {
            return res.status(403).json({
                message: "This account is suspended. Contact AgroFarming support."
            });
        }

        res.json({
            message: "Shop login successful",
            shop: {
                id: shop._id,
                shopName: shop.shopName
            }
        });
    } catch (error) {
        console.error("SHOP LOGIN ERROR:", error.message);
        res.status(500).json({ message: "Shop login failed" });
    }
});

router.get("/nearby", async (req, res) => {
    try {
        const village = typeof req.query.village === "string"
            ? req.query.village.trim()
            : "";
        const hasLatitude = req.query.latitude !== undefined;
        const hasLongitude = req.query.longitude !== undefined;
        if (hasLatitude !== hasLongitude || (!hasLatitude && !village)) {
            return res.status(400).json({
                message: "Provide your GPS coordinates or village"
            });
        }

        let shops;
        let distanceByShop = new Map();
        if (hasLatitude) {
            const latitude = Number(req.query.latitude);
            const longitude = Number(req.query.longitude);
            if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
                !Number.isFinite(longitude) || longitude < -180 ||
                longitude > 180) {
                return res.status(400).json({
                    message: "Enter valid GPS coordinates"
                });
            }

            const locatedShops = await Shop.find({
                sameDayDelivery: true,
                accountStatus: { $ne: "Suspended" },
                latitude: { $exists: true },
                longitude: { $exists: true }
            }).select("shopName ownerName mobile village address latitude longitude");

            const nearby = locatedShops
                .map(shop => ({
                    shop,
                    distance: distanceInKilometers(
                        latitude,
                        longitude,
                        shop.latitude,
                        shop.longitude
                    )
                }))
                .filter(item => item.distance <= DELIVERY_RADIUS_KM)
                .sort((left, right) => left.distance - right.distance);
            shops = nearby.map(item => item.shop);
            distanceByShop = new Map(nearby.map(item => [
                String(item.shop._id),
                Math.round(item.distance * 10) / 10
            ]));
        } else {
            const escapedVillage = village.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            shops = await Shop.find({
                village: { $regex: `^${escapedVillage}$`, $options: "i" },
                sameDayDelivery: true,
                accountStatus: { $ne: "Suspended" }
            }).select("shopName ownerName mobile village address");
        }

        if (shops.length === 0) {
            return res.json([]);
        }

        const products = await Product.find({
            shopId: { $in: shops.map(shop => shop._id) },
            stock: { $gt: 0 }
        }).sort({ name: 1 });
        const productsByShop = new Map();
        products.forEach(product => {
            const key = String(product.shopId);
            if (!productsByShop.has(key)) {
                productsByShop.set(key, []);
            }
            productsByShop.get(key).push(product);
        });

        res.json(shops.map(shop => ({
            id: shop._id,
            shopName: shop.shopName,
            ownerName: shop.ownerName,
            mobile: shop.mobile,
            village: shop.village,
            address: shop.address,
            distanceKm: distanceByShop.get(String(shop._id)),
            products: productsByShop.get(String(shop._id)) || []
        })));
    } catch (error) {
        console.error("NEARBY SHOPS ERROR:", error.message);
        res.status(500).json({ message: "Unable to find nearby shops" });
    }
});

router.get("/:shopId/products", async (req, res) => {
    try {
        const { shopId } = req.params;
        if (!mongoose.isValidObjectId(shopId)) {
            return res.status(400).json({ message: "Invalid shop" });
        }

        if (!(await Shop.exists({
            _id: shopId,
            accountStatus: { $ne: "Suspended" }
        }))) {
            return res.status(404).json({ message: "Shop not found" });
        }

        const products = await Product.find({ shopId }).sort({ name: 1 });
        res.json(products);
    } catch (error) {
        console.error("SHOP PRODUCT FETCH ERROR:", error.message);
        res.status(500).json({ message: "Unable to load shop products" });
    }
});

router.post("/:shopId/products", async (req, res) => {
    try {
        const { shopId } = req.params;
        const { name, description = "", price, stock } = req.body || {};

        if (!mongoose.isValidObjectId(shopId)) {
            return res.status(400).json({ message: "Invalid shop" });
        }

        const productName = typeof name === "string" ? name.trim() : "";
        const productDescription = typeof description === "string"
            ? description.trim()
            : "";
        const productPrice = Number(price);
        const productStock = Number(stock);

        if (!productName || !Number.isFinite(productPrice) ||
            productPrice <= 0 || !Number.isInteger(productStock) ||
            productStock < 0) {
            return res.status(400).json({
                message: "Enter a product name, a price above zero, and valid stock"
            });
        }

        if (!(await Shop.exists({
            _id: shopId,
            accountStatus: { $ne: "Suspended" }
        }))) {
            return res.status(404).json({ message: "Shop not found" });
        }

        const product = await Product.create({
            shopId,
            name: productName,
            description: productDescription,
            price: productPrice,
            stock: productStock
        });
        res.status(201).json({
            message: "Product added successfully",
            product
        });
    } catch (error) {
        console.error("PRODUCT CREATE ERROR:", error.message);
        res.status(500).json({ message: "Unable to add product" });
    }
});

module.exports = router;
