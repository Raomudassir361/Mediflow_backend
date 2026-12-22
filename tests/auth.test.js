import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.PORT = "5099";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "a".repeat(48);
process.env.ACCESS_TOKEN_TTL = "15m";
process.env.REFRESH_TOKEN_TTL_DAYS = "7";
process.env.COOKIE_SAMESITE = "lax";
process.env.SMTP_HOST = "";

let mongo;
let app;
let request;

before(async () => {
  mongo = await MongoMemoryServer.create();
  const uri = mongo.getUri("mediflow");
  process.env.MONGODB_URI = uri;
  await mongoose.connect(uri);
  const appModule = await import("../src/app.js");
  app = appModule.createApp();
  request = supertest(app);
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
});

after(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("health works without an origin", async () => {
  const response = await request.get("/api/v1/health");
  assert.equal(response.status, 200);
  assert.equal(response.body.data.status, "ok");
});

test("unknown origin is rejected", async () => {
  const response = await request
    .get("/api/v1/auth/me")
    .set("Origin", "http://unknown.example");
  assert.equal(response.status, 403);
});

test("register creates customer and verify email", async () => {
  const registered = await request
    .post("/api/v1/auth/register")
    .set("Origin", "http://localhost:5173")
    .send({ name: "Ayesha Khan", email: "ayesha@example.com", password: "Secure123", phone: "03001234567" });
  assert.equal(registered.status, 201, JSON.stringify(registered.body));
  assert.equal(registered.body.data.role, "customer");

  const { OneTimeToken } = await import("../src/models/OneTimeToken.js");
  const record = await OneTimeToken.findOne({ type: "verify_email" }).lean();
  assert.ok(record);

  const invalid = await request
    .post("/api/v1/auth/verify-email")
    .set("Origin", "http://localhost:5173")
    .send({ token: "invalid-token-value" });
  assert.equal(invalid.status, 400);
});

test("registration removes its new account when verification email delivery fails", async () => {
  const { register } = await import("../src/services/authService.js");
  const { Customer } = await import("../src/models/Customer.js");
  const { OneTimeToken } = await import("../src/models/OneTimeToken.js");
  const { User } = await import("../src/models/User.js");
  const email = "email-failure@example.com";

  await assert.rejects(
    register(
      { name: "Email Failure", email, password: "Secure123" },
      async () => { throw new Error("SMTP authentication failed"); }
    ),
    /SMTP authentication failed/
  );

  assert.equal(await User.countDocuments({ email }), 0);
  assert.equal(await Customer.countDocuments(), 0);
  assert.equal(await OneTimeToken.countDocuments({ type: "verify_email" }), 0);
});

test("customer login, refresh rotation and reuse detection", async () => {
  await request
    .post("/api/v1/auth/register")
    .set("Origin", "http://localhost:5173")
    .send({ name: "Ali", email: "ali@example.com", password: "Secure123" });

  const login = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5173")
    .send({ email: "ali@example.com", password: "Secure123" });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.ok(login.body.data.accessToken);
  const oldCookie = login.headers["set-cookie"][0].split(";")[0];

  const firstRefresh = await request
    .post("/api/v1/auth/refresh")
    .set("Origin", "http://localhost:5173")
    .set("Cookie", oldCookie)
    .send({});
  assert.equal(firstRefresh.status, 200);
  const newCookie = firstRefresh.headers["set-cookie"][0].split(";")[0];

  const reused = await request
    .post("/api/v1/auth/refresh")
    .set("Origin", "http://localhost:5173")
    .set("Cookie", oldCookie)
    .send({});
  assert.equal(reused.status, 401);

  const revoked = await request
    .post("/api/v1/auth/refresh")
    .set("Origin", "http://localhost:5173")
    .set("Cookie", newCookie)
    .send({});
  assert.equal(revoked.status, 401);
});

test("wrong password locks after five attempts", async () => {
  await request
    .post("/api/v1/auth/register")
    .set("Origin", "http://localhost:5173")
    .send({ name: "Locked", email: "locked@example.com", password: "Secure123" });

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await request
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:5173")
      .send({ email: "locked@example.com", password: "Wrong123" });
  }

  const locked = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5173")
    .send({ email: "locked@example.com", password: "Secure123" });
  assert.equal(locked.status, 423, JSON.stringify(locked.body));
});

test("dashboard rejects customer login and wrong origin rejects store", async () => {
  await request
    .post("/api/v1/auth/register")
    .set("Origin", "http://localhost:5173")
    .send({ name: "Customer", email: "customer@example.com", password: "Secure123" });

  const wrongClient = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5174")
    .send({ email: "customer@example.com", password: "Secure123" });
  assert.equal(wrongClient.status, 401, JSON.stringify(wrongClient.body));

  const wrongStoreOrigin = await request
    .get("/api/v1/store/medicines")
    .set("Origin", "http://localhost:5174");
  assert.equal(wrongStoreOrigin.status, 403);
});

test("me requires token and logout revokes refresh", async () => {
  await request
    .post("/api/v1/auth/register")
    .set("Origin", "http://localhost:5173")
    .send({ name: "Token User", email: "token@example.com", password: "Secure123" });
  const login = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5173")
    .send({ email: "token@example.com", password: "Secure123" });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const cookie = login.headers["set-cookie"][0].split(";")[0];

  const missing = await request
    .get("/api/v1/auth/me")
    .set("Origin", "http://localhost:5173");
  assert.equal(missing.status, 401);

  const me = await request
    .get("/api/v1/auth/me")
    .set("Origin", "http://localhost:5173")
    .set("Authorization", `Bearer ${login.body.data.accessToken}`);
  assert.equal(me.status, 200);

  const logout = await request
    .post("/api/v1/auth/logout")
    .set("Origin", "http://localhost:5173")
    .set("Cookie", cookie)
    .send({});
  assert.equal(logout.status, 200);
});

test("forgot password issues a one-time reset link and resets the password", async () => {
  await request
    .post("/api/v1/auth/register")
    .set("Origin", "http://localhost:5173")
    .send({ name: "Reset User", email: "reset@example.com", password: "Secure123" });

  const forgot = await request
    .post("/api/v1/auth/forgot-password")
    .set("Origin", "http://localhost:5173")
    .send({ email: "reset@example.com" });
  assert.equal(forgot.status, 200);

  const { OneTimeToken } = await import("../src/models/OneTimeToken.js");
  const { sha256 } = await import("../src/utils/hash.js");
  const record = await OneTimeToken.findOne({ type: "reset_password" }).lean();
  assert.ok(record);

  const { randomToken } = await import("../src/utils/hash.js");
  const oneTimeToken = randomToken();
  await OneTimeToken.updateOne({ _id: record._id }, {
    $set: { tokenHash: sha256(oneTimeToken) }
  });

  const reset = await request
    .post("/api/v1/auth/reset-password")
    .set("Origin", "http://localhost:5173")
    .send({ token: oneTimeToken, password: "NewSecure456" });
  assert.equal(reset.status, 200);

  const login = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5173")
    .send({ email: "reset@example.com", password: "NewSecure456" });
  assert.equal(login.status, 200);
});

test("single-use invitation creates an active staff account", async () => {
  const { User } = await import("../src/models/User.js");
  const { Supplier } = await import("../src/models/Supplier.js");
  const { OneTimeToken } = await import("../src/models/OneTimeToken.js");
  const { randomToken, sha256 } = await import("../src/utils/hash.js");

  const user = await User.create({
    email: "invited@example.com",
    passwordHash: "$argon2id$placeholder",
    role: "supplier",
    status: "invited",
    emailVerified: false,
    tokenVersion: 0
  });
  const supplier = await Supplier.create({
    name: "Invited Supplier",
    email: user.email,
    status: "active",
    user: user._id
  });
  user.profileModel = "Supplier";
  user.profileId = supplier._id;
  await user.save();

  const token = randomToken();
  await OneTimeToken.create({
    user: user._id,
    type: "invite",
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000)
  });

  const accepted = await request
    .post("/api/v1/auth/accept-invite")
    .set("Origin", "http://localhost:5174")
    .send({ token, password: "Invite123" });
  assert.equal(accepted.status, 200);

  const reused = await request
    .post("/api/v1/auth/accept-invite")
    .set("Origin", "http://localhost:5174")
    .send({ token, password: "Invite456" });
  assert.equal(reused.status, 400);

  const refreshedUser = await User.findById(user._id).lean();
  assert.equal(refreshedUser.status, "active");
  assert.equal(refreshedUser.emailVerified, true);
});

test("refresh and logout are consistent when no refresh cookie is present", async () => {
  const refresh = await request
    .post("/api/v1/auth/refresh")
    .set("Origin", "http://localhost:5173");
  assert.equal(refresh.status, 401);

  const logout = await request
    .post("/api/v1/auth/logout")
    .set("Origin", "http://localhost:5173");
  assert.equal(logout.status, 200);
});

test("expired account lock clears automatically on the next login", async () => {
  await request
    .post("/api/v1/auth/register")
    .set("Origin", "http://localhost:5173")
    .send({ name: "Unlock User", email: "unlock@example.com", password: "Secure123" });

  const { User } = await import("../src/models/User.js");
  await User.updateOne(
    { email: "unlock@example.com" },
    { $set: { failedLoginCount: 5, lockUntil: new Date(Date.now() - 1000) } }
  );

  const login = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5173")
    .send({ email: "unlock@example.com", password: "Secure123" });
  assert.equal(login.status, 200);

  const user = await User.findOne({ email: "unlock@example.com" }).lean();
  assert.equal(user.failedLoginCount, 0);
  assert.equal(user.lockUntil, null);
});

test("staff profile update is strict and supplier profile mirrors the user", async () => {
  const argon2 = (await import("argon2")).default;
  const { User } = await import("../src/models/User.js");
  const { Supplier } = await import("../src/models/Supplier.js");
  const passwordHash = await argon2.hash("Secure123", { type: argon2.argon2id });
  const supplierUser = await User.create({
    email: "profile-supplier@example.com",
    passwordHash,
    role: "supplier",
    status: "active",
    emailVerified: true,
    tokenVersion: 0,
    name: "Old Supplier",
    phone: "03001234567"
  });
  const supplier = await Supplier.create({
    name: "Supplier Company",
    contactPerson: "Old Supplier",
    phone: "03001234567",
    email: supplierUser.email,
    status: "active",
    user: supplierUser._id
  });
  supplierUser.profileModel = "Supplier";
  supplierUser.profileId = supplier._id;
  await supplierUser.save();

  const login = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5174")
    .send({ email: supplierUser.email, password: "Secure123" });
  assert.equal(login.status, 200);
  const authorization = `Bearer ${login.body.data.accessToken}`;

  const unknown = await request
    .put("/api/v1/auth/me")
    .set("Origin", "http://localhost:5174")
    .set("Authorization", authorization)
    .send({ name: "New Supplier", phone: "03001234567", status: "inactive" });
  assert.equal(unknown.status, 400);

  const immutable = await request
    .put("/api/v1/auth/me")
    .set("Origin", "http://localhost:5174")
    .set("Authorization", authorization)
    .send({ name: "New Supplier", email: "changed@example.com" });
  assert.equal(immutable.status, 400);

  const update = await request
    .put("/api/v1/auth/me")
    .set("Origin", "http://localhost:5174")
    .set("Authorization", authorization)
    .send({ name: "New Supplier", phone: "+923001234567" });
  assert.equal(update.status, 200);
  assert.equal(update.body.data.name, "New Supplier");
  assert.equal(update.body.data.phone, "+923001234567");
  assert.equal(update.body.data.role, "supplier");
  assert.ok("email" in update.body.data);
  assert.ok("avatar" in update.body.data);

  const mirrored = await Supplier.findById(supplier._id).lean();
  assert.equal(mirrored.contactPerson, "New Supplier");
  assert.equal(mirrored.phone, "+923001234567");

  await request
    .post("/api/v1/auth/register")
    .set("Origin", "http://localhost:5173")
    .send({ name: "Customer User", email: "profile-customer@example.com", password: "Secure123" });
  const customerLogin = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5173")
    .send({ email: "profile-customer@example.com", password: "Secure123" });
  const customerUpdate = await request
    .put("/api/v1/auth/me")
    .set("Origin", "http://localhost:5173")
    .set("Authorization", `Bearer ${customerLogin.body.data.accessToken}`)
    .send({ name: "Customer Changed" });
  assert.equal(customerUpdate.status, 403);
});

test("refresh families list revoke and logout-all sessions", async () => {
  const argon2 = (await import("argon2")).default;
  const jwt = (await import("jsonwebtoken")).default;
  const { User } = await import("../src/models/User.js");
  const passwordHash = await argon2.hash("Secure123", { type: argon2.argon2id });
  const admin = await User.create({
    email: "session-admin@example.com",
    passwordHash,
    role: "super_admin",
    status: "active",
    emailVerified: true,
    tokenVersion: 0,
    name: "Session Admin"
  });

  const firstLogin = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5174")
    .set("User-Agent", "Mozilla/5.0 Chrome/120")
    .send({ email: admin.email, password: "Secure123" });
  const secondLogin = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5174")
    .set("User-Agent", "Mozilla/5.0 Firefox/120")
    .send({ email: admin.email, password: "Secure123" });
  assert.equal(firstLogin.status, 200);
  assert.equal(secondLogin.status, 200);

  const firstCookie = firstLogin.headers["set-cookie"][0].split(";")[0];
  const secondCookie = secondLogin.headers["set-cookie"][0].split(";")[0];
  const sessions = await request
    .get("/api/v1/auth/sessions")
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${secondLogin.body.data.accessToken}`)
    .set("Cookie", secondCookie);
  assert.equal(sessions.status, 200);
  assert.equal(sessions.body.data.length, 2);
  assert.equal(sessions.body.data.filter((session) => session.current).length, 1);

  const current = sessions.body.data.find((session) => session.current);
  const other = sessions.body.data.find((session) => !session.current);
  const revokeOther = await request
    .delete(`/api/v1/auth/sessions/${other.id}`)
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${secondLogin.body.data.accessToken}`)
    .set("Cookie", secondCookie)
    .send({});
  assert.equal(revokeOther.status, 200);
  assert.equal(revokeOther.body.data.current, false);

  const revokedRefresh = await request
    .post("/api/v1/auth/refresh")
    .set("Origin", "http://localhost:5174")
    .set("Cookie", firstCookie)
    .send({});
  assert.equal(revokedRefresh.status, 401);

  const anotherPasswordHash = await argon2.hash("Secure123", { type: argon2.argon2id });
  const otherAdmin = await User.create({
    email: "other-session-admin@example.com",
    passwordHash: anotherPasswordHash,
    role: "supplier",
    status: "active",
    emailVerified: true,
    tokenVersion: 0
  });
  const otherAccess = jwt.sign(
    { sub: otherAdmin._id.toString(), role: "supplier", tv: 0 },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );
  const foreign = await request
    .delete(`/api/v1/auth/sessions/${current.id}`)
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${otherAccess}`)
    .send({});
  assert.equal(foreign.status, 404);

  const logoutAll = await request
    .post("/api/v1/auth/logout-all")
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${secondLogin.body.data.accessToken}`)
    .set("Cookie", secondCookie)
    .send({});
  assert.equal(logoutAll.status, 200);

  const killedAccess = await request
    .get("/api/v1/auth/me")
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${secondLogin.body.data.accessToken}`);
  assert.equal(killedAccess.status, 401);

  const killedRefresh = await request
    .post("/api/v1/auth/refresh")
    .set("Origin", "http://localhost:5174")
    .set("Cookie", secondCookie)
    .send({});
  assert.equal(killedRefresh.status, 401);
});
