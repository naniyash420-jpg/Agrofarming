const crypto = require("crypto");
const mongoose = require("mongoose");
const Officer = require("./models/officer");

const TOKEN_LIFETIME_SECONDS = 12 * 60 * 60;

function signAccessToken(claims) {
    const secret = process.env.OFFICER_AUTH_SECRET;
    if (!secret || secret.length < 11) {
        throw new Error("OFFICER_AUTH_SECRET must contain at least 11 characters");
    }

    const payload = Buffer.from(JSON.stringify({
        ...claims,
        exp: Math.floor(Date.now() / 1000) + TOKEN_LIFETIME_SECONDS
    })).toString("base64url");
    const signature = crypto
        .createHmac("sha256", secret)
        .update(payload)
        .digest("base64url");

    return `${payload}.${signature}`;
}

function createAccessToken(officer) {
    return signAccessToken({ sub: officer._id.toString() });
}

function createSharedAccessToken() {
    const secret = process.env.OFFICER_AUTH_SECRET;
    const accessCode = process.env.OFFICER_ACCESS_CODE;
    if (!secret || secret.length < 11 ||
        !accessCode || accessCode.length < 11) {
        throw new Error("Officer access code and authentication secret must contain at least 11 characters");
    }

    const accessCodeVersion = crypto
        .createHmac("sha256", secret)
        .update(accessCode)
        .digest("base64url");
    return signAccessToken({
        scope: "shared-officer",
        accessCodeVersion
    });
}

function verifyAccessToken(token, secret = process.env.OFFICER_AUTH_SECRET) {
    if (!secret || typeof token !== "string") return null;

    const segments = token.split(".");
    if (segments.length !== 2) return null;

    const [payload, signature] = segments;
    const expectedSignature = crypto
        .createHmac("sha256", secret)
        .update(payload)
        .digest("base64url");
    const actualBytes = Buffer.from(signature);
    const expectedBytes = Buffer.from(expectedSignature);
    if (actualBytes.length !== expectedBytes.length ||
        !crypto.timingSafeEqual(actualBytes, expectedBytes)) {
        return null;
    }

    try {
        const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        if (!Number.isInteger(claims.exp) ||
            claims.exp <= Math.floor(Date.now() / 1000)) {
            return null;
        }
        if (claims.scope === "shared-officer") {
            if (typeof claims.accessCodeVersion !== "string") return null;
        } else if (claims.scope !== undefined ||
            typeof claims.sub !== "string" ||
            !mongoose.isValidObjectId(claims.sub)) {
            return null;
        }
        return claims;
    } catch (error) {
        return null;
    }
}

async function requireApprovedOfficer(req, res, next) {
    if (!process.env.OFFICER_AUTH_SECRET ||
        process.env.OFFICER_AUTH_SECRET.length < 11) {
        return res.status(503).json({
            message: "Officer authentication needs an 11-character OFFICER_AUTH_SECRET in backend/.env."
        });
    }

    const authorization = req.get("authorization") || "";
    const match = authorization.match(/^Bearer\s+(\S+)$/i);
    const claims = match ? verifyAccessToken(match[1]) : null;
    if (!claims) {
        return res.status(401).json({ message: "Sign in with an approved Officer account." });
    }

    if (claims.scope === "shared-officer") {
        const accessCode = process.env.OFFICER_ACCESS_CODE;
        if (!accessCode || accessCode.length < 11) {
            return res.status(503).json({
                message: "Officer shared access needs an 11-character OFFICER_ACCESS_CODE in backend/.env."
            });
        }

        const expectedVersion = crypto
            .createHmac("sha256", process.env.OFFICER_AUTH_SECRET)
            .update(accessCode)
            .digest("base64url");
        const expectedBytes = Buffer.from(expectedVersion);
        const actualBytes = Buffer.from(claims.accessCodeVersion);
        if (expectedBytes.length !== actualBytes.length ||
            !crypto.timingSafeEqual(expectedBytes, actualBytes)) {
            return res.status(401).json({ message: "The shared Officer code has changed. Sign in again." });
        }

        req.officer = {
            _id: null,
            name: "Shared Officer",
            mobile: "",
            department: "Shared access",
            role: "officer",
            status: "Approved"
        };
        return next();
    }

    try {
        const officer = await Officer.findById(claims.sub).select("-password");
        if (!officer || officer.status !== "Approved") {
            return res.status(403).json({ message: "This account is not approved for Officer access." });
        }

        req.officer = officer;
        next();
    } catch (error) {
        console.error("OFFICER AUTH ERROR:", error.message);
        res.status(500).json({ message: "Unable to verify Officer access." });
    }
}

module.exports = {
    createAccessToken,
    createSharedAccessToken,
    requireApprovedOfficer,
    verifyAccessToken
};
