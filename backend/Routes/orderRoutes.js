const express = require("express");
const mongoose = require("mongoose");
const Farmer = require("../models/farmer");
const Shop = require("../models/shop");
const Product = require("../models/product");
const Order = require("../models/order");

const router = express.Router();

router.post("/", async (req, res) => {
    try {
        const { farmerId, productId, quantity } = req.body || {};
        const requestedQuantity = Number(quantity);

        if (!mongoose.isValidObjectId(farmerId) ||
            !mongoose.isValidObjectId(productId) ||
            !Number.isInteger(requestedQuantity) || requestedQuantity < 1) {
            return res.status(400).json({
                message: "Choose a product and enter a valid quantity"
            });
        }

        const farmer = await Farmer.findById(farmerId).select("name village accountStatus");
        if (!farmer) {
            return res.status(404).json({ message: "Farmer not found" });
        }
        if (farmer.accountStatus === "Suspended") {
            return res.status(403).json({ message: "This farmer account is suspended." });
        }

        const product = await Product.findOne({
            _id: productId,
            stock: { $gt: 0 }
        });
        if (!product || product.stock < requestedQuantity) {
            return res.status(409).json({
                message: "There is not enough stock for this order"
            });
        }

        const shop = await Shop.findOne({
            _id: product.shopId,
            sameDayDelivery: true,
            accountStatus: { $ne: "Suspended" }
        });
        if (!shop) {
            return res.status(404).json({
                message: "This shop is no longer available for same-day delivery"
            });
        }

        const order = await Order.create({
            farmerId,
            shopId: shop._id,
            productId: product._id,
            productName: product.name,
            quantity: requestedQuantity,
            unitPrice: product.price,
            statusHistory: [{
                status: "Pending",
                updatedBy: "Farmer"
            }]
        });

        res.status(201).json({
            message: "Order request sent. The shop will confirm same-day delivery.",
            order
        });
    } catch (error) {
        console.error("ORDER CREATE ERROR:", error.message);
        res.status(500).json({ message: "Unable to place order request" });
    }
});

router.get("/farmer/:farmerId", async (req, res) => {
    try {
        const { farmerId } = req.params;
        if (!mongoose.isValidObjectId(farmerId)) {
            return res.status(400).json({ message: "Invalid farmer" });
        }
        if (!(await Farmer.exists({
            _id: farmerId,
            accountStatus: { $ne: "Suspended" }
        }))) {
            return res.status(404).json({ message: "Farmer not found" });
        }

        const orders = await Order.find({ farmerId })
            .populate("shopId", "shopName mobile village")
            .sort({ createdAt: -1 });
        res.json(orders);
    } catch (error) {
        console.error("FARMER ORDER FETCH ERROR:", error.message);
        res.status(500).json({ message: "Unable to load your orders" });
    }
});

router.get("/shop/:shopId", async (req, res) => {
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

        const orders = await Order.find({ shopId })
            .populate("farmerId", "name mobile village")
            .sort({ createdAt: -1 });
        res.json(orders);
    } catch (error) {
        console.error("SHOP ORDER FETCH ERROR:", error.message);
        res.status(500).json({ message: "Unable to load shop orders" });
    }
});

router.patch("/:orderId/cancel", async (req, res) => {
    try {
        const { orderId } = req.params;
        const { farmerId } = req.body || {};
        if (!mongoose.isValidObjectId(orderId) ||
            !mongoose.isValidObjectId(farmerId)) {
            return res.status(400).json({
                message: "Invalid order or farmer"
            });
        }
        if (!(await Farmer.exists({
            _id: farmerId,
            accountStatus: { $ne: "Suspended" }
        }))) {
            return res.status(403).json({ message: "This farmer account is suspended or unavailable." });
        }

        const order = await Order.findOne({
            _id: orderId,
            farmerId,
            status: { $in: ["Pending", "Confirmed"] }
        });
        if (!order) {
            const existingOrder = await Order.exists({ _id: orderId, farmerId });
            return res.status(existingOrder ? 409 : 404).json({
                message: existingOrder
                    ? "Orders can only be cancelled before pickup"
                    : "Order not found"
            });
        }

        const cancelledAt = new Date();
        const cancelledOrder = await Order.findOneAndUpdate(
            { _id: orderId, farmerId, status: order.status },
            {
                $set: { status: "Cancelled" },
                $push: {
                    statusHistory: {
                        status: "Cancelled",
                        updatedBy: "Farmer",
                        updatedAt: cancelledAt
                    }
                }
            },
            { returnDocument: "after", runValidators: true }
        );
        if (!cancelledOrder) {
            return res.status(409).json({
                message: "The order was updated before it could be cancelled"
            });
        }

        if (order.status === "Confirmed") {
            try {
                const stockRestore = await Product.updateOne(
                    { _id: order.productId, shopId: order.shopId },
                    { $inc: { stock: order.quantity } }
                );
                if (stockRestore.modifiedCount !== 1) {
                    throw new Error("Product stock could not be restored");
                }
            } catch (error) {
                const rollback = await Order.findOneAndUpdate(
                    { _id: orderId, farmerId, status: "Cancelled" },
                    {
                        $set: { status: "Confirmed" },
                        $pull: {
                            statusHistory: {
                                status: "Cancelled",
                                updatedBy: "Farmer",
                                updatedAt: cancelledAt
                            }
                        }
                    },
                    { returnDocument: "after", runValidators: true }
                );
                if (!rollback) {
                    console.error("ORDER CANCEL ROLLBACK ERROR:", error.message);
                    return res.status(500).json({
                        message: "Cancellation failed; please contact the shop"
                    });
                }
                throw error;
            }
        }

        res.json({
            message: "Order cancelled successfully",
            order: cancelledOrder
        });
    } catch (error) {
        console.error("ORDER CANCEL ERROR:", error.message);
        res.status(500).json({ message: "Unable to cancel order" });
    }
});

router.patch("/:orderId/status", async (req, res) => {
    try {
        const { orderId } = req.params;
        const { shopId, status } = req.body || {};
        if (!mongoose.isValidObjectId(orderId) ||
            !mongoose.isValidObjectId(shopId) ||
            !["Confirmed", "Declined", "PickedUp", "Delivered"].includes(status)) {
            return res.status(400).json({ message: "Invalid order update" });
        }
        if (!(await Shop.exists({
            _id: shopId,
            accountStatus: { $ne: "Suspended" }
        }))) {
            return res.status(403).json({ message: "This shop account is suspended or unavailable." });
        }

        const order = await Order.findOne({ _id: orderId, shopId });
        if (!order) {
            return res.status(404).json({
                message: "Order not found"
            });
        }

        const allowedTransitions = {
            Pending: ["Confirmed", "Declined"],
            Confirmed: ["PickedUp"],
            PickedUp: ["Delivered"]
        };
        if (!allowedTransitions[order.status] ||
            !allowedTransitions[order.status].includes(status)) {
            return res.status(409).json({
                message: `Cannot change an order from ${order.status} to ${status}`
            });
        }

        let stockReserved = false;
        if (status === "Confirmed") {
            const stockUpdate = await Product.updateOne(
                {
                    _id: order.productId,
                    shopId,
                    stock: { $gte: order.quantity }
                },
                { $inc: { stock: -order.quantity } }
            );
            if (stockUpdate.modifiedCount !== 1) {
                return res.status(409).json({
                    message: "Not enough stock to confirm this order"
                });
            }
            stockReserved = true;
        }

        let updatedOrder;
        try {
            updatedOrder = await Order.findOneAndUpdate(
                { _id: orderId, shopId, status: order.status },
                {
                    $set: { status },
                    $push: {
                        statusHistory: {
                            status,
                            updatedBy: "Shop",
                            updatedAt: new Date()
                        }
                    }
                },
                { returnDocument: "after", runValidators: true }
            );
        } catch (error) {
            if (stockReserved) {
                const rollback = await Product.updateOne(
                    { _id: order.productId, shopId },
                    { $inc: { stock: order.quantity } }
                );
                if (rollback.modifiedCount !== 1) {
                    console.error("ORDER STOCK ROLLBACK ERROR:", error.message);
                    return res.status(500).json({
                        message: "Order update failed and stock could not be restored"
                    });
                }
            }
            throw error;
        }

        if (!updatedOrder && stockReserved) {
            const rollback = await Product.updateOne(
                { _id: order.productId, shopId },
                { $inc: { stock: order.quantity } }
            );
            if (rollback.modifiedCount !== 1) {
                return res.status(500).json({
                    message: "Order changed concurrently and stock could not be restored"
                });
            }
        }

        if (!updatedOrder) {
            return res.status(409).json({
                message: "This order was updated by another request"
            });
        }

        res.json({
            message: {
                Confirmed: "Same-day delivery confirmed",
                Declined: "Order declined",
                PickedUp: "Order marked picked up by the delivery person",
                Delivered: "Order marked delivered"
            }[status],
            order: updatedOrder
        });
    } catch (error) {
        console.error("ORDER STATUS UPDATE ERROR:", error.message);
        res.status(500).json({ message: "Unable to update order status" });
    }
});

module.exports = router;
