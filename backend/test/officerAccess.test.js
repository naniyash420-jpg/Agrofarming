const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const Farmer = require("../models/farmer");
const officerRoutes = require("../Routes/officerRoutes");
const farmerRoutes = require("../Routes/farmerRoutes");

test("all Officers use the shared code and code rotation revokes existing access", {
    timeout: 60000
}, async t => {
    const previousAuthSecret = process.env.OFFICER_AUTH_SECRET;
    const previousAccessCode = process.env.OFFICER_ACCESS_CODE;
    process.env.OFFICER_AUTH_SECRET = "a".repeat(11);
    process.env.OFFICER_ACCESS_CODE = "c".repeat(11);

    const mongoServer = await MongoMemoryServer.create();
    const app = express();
    app.use(express.json());
    app.use("/api/officers", officerRoutes);
    app.use("/api/farmers", farmerRoutes);
    const server = app.listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect();
        await mongoServer.stop();
        if (previousAuthSecret === undefined) delete process.env.OFFICER_AUTH_SECRET;
        else process.env.OFFICER_AUTH_SECRET = previousAuthSecret;
        if (previousAccessCode === undefined) delete process.env.OFFICER_ACCESS_CODE;
        else process.env.OFFICER_ACCESS_CODE = previousAccessCode;
    });

    await mongoose.connect(mongoServer.getUri("OfficerSharedAccessTest"));
    await Farmer.init();

    async function request(path, { method = "GET", body, token } = {}) {
        const headers = {};
        if (body !== undefined) headers["Content-Type"] = "application/json";
        if (token) headers.Authorization = `Bearer ${token}`;
        return fetch(`${baseUrl}${path}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body)
        });
    }

    const applicationResponse = await request("/api/officers/register", {
        method: "POST",
        body: { name: "Test Officer", mobile: "9000000001", password: "test-password" }
    });
    assert.equal(applicationResponse.status, 410);

    const invalidLogin = await request("/api/officers/login", {
        method: "POST",
        body: { accessCode: "x".repeat(11) }
    });
    assert.equal(invalidLogin.status, 401);

    const login = await request("/api/officers/login", {
        method: "POST",
        body: { accessCode: process.env.OFFICER_ACCESS_CODE }
    });
    assert.equal(login.status, 200);
    const session = await login.json();
    assert.equal(session.officer.name, "Shared Officer");
    assert.equal(session.officer.role, "officer");

    const profile = await request("/api/officers/me", { token: session.token });
    assert.equal(profile.status, 200);
    assert.equal((await profile.json()).officer.name, "Shared Officer");

    const unauthorizedRecords = await request("/api/officers/admin/records");
    assert.equal(unauthorizedRecords.status, 401);

    const farmer = await Farmer.create({
        name: "Test Farmer",
        mobile: "9000000002",
        village: "Test Village",
        landArea: "2 acres",
        cropType: "Rice",
        password: await bcrypt.hash("farmer-password", 12)
    });
    const suspendResponse = await request(
        `/api/officers/admin/accounts/farmers/${farmer._id}/status`,
        { method: "PATCH", body: { status: "Suspended" }, token: session.token }
    );
    assert.equal(suspendResponse.status, 200);

    const suspendedFarmerLogin = await request("/api/farmers/login", {
        method: "POST",
        body: { mobile: "9000000002", password: "farmer-password" }
    });
    assert.equal(suspendedFarmerLogin.status, 403);

    process.env.OFFICER_ACCESS_CODE = "d".repeat(11);
    const revokedSession = await request("/api/officers/admin/records", {
        token: session.token
    });
    assert.equal(revokedSession.status, 401);

    const rotatedCodeLogin = await request("/api/officers/login", {
        method: "POST",
        body: { accessCode: process.env.OFFICER_ACCESS_CODE }
    });
    assert.equal(rotatedCodeLogin.status, 200);
    const rotatedSession = await rotatedCodeLogin.json();

    const recordsResponse = await request("/api/officers/admin/records", {
        token: rotatedSession.token
    });
    assert.equal(recordsResponse.status, 200);
    const records = await recordsResponse.json();
    assert.equal(records.farmers.length, 1);
    assert.equal(records.farmers[0].accountStatus, "Suspended");
    assert.equal(Object.prototype.hasOwnProperty.call(records.farmers[0], "password"), false);
    assert.equal(records.diagnoses.stored, false);
});
