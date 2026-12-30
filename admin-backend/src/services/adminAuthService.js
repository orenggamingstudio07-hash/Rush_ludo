const crypto = require("node:crypto");
const { HttpError } = require("../errors/httpError");
const { permissionsForRole, resolveAdminRole } = require("../middleware/requireRole");

const ADMIN_ACCOUNTS_COLLECTION = "admin_accounts";
const ADMIN_SESSIONS_COLLECTION = "admin_sessions";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

const isProduction = process.env.NODE_ENV === "production";
const DEFAULT_ADMIN = {
  email: process.env.ADMIN_DEFAULT_EMAIL?.trim() || (isProduction ? "" : "admin@gmail.com"),
  password: process.env.ADMIN_DEFAULT_PASSWORD || (isProduction ? "" : "123456"),
  displayName: process.env.ADMIN_DEFAULT_DISPLAY_NAME?.trim() || "Admin",
  role: "SUPER_ADMIN",
};

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) {
    return false;
  }

  const [salt, hash] = storedHash.split(":");
  const candidate = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, "hex");

  if (candidate.length !== expected.length) {
    return false;
  }

  return crypto.timingSafeEqual(candidate, expected);
}

function createSessionToken() {
  return crypto.randomBytes(32).toString("hex");
}

function publicAdmin(admin) {
  const role = resolveAdminRole(admin?.role);
  return {
    id: String(admin._id),
    email: admin.email,
    displayName: admin.displayName || "Admin",
    role,
    permissions: permissionsForRole(role),
    disabled: Boolean(admin.disabled),
  };
}

class AdminAuthService {
  constructor(database) {
    this.database = database;
    this.accounts = database.collection(ADMIN_ACCOUNTS_COLLECTION);
    this.sessions = database.collection(ADMIN_SESSIONS_COLLECTION);
  }

  async ensureIndexes() {
    await Promise.all([
      this.accounts.createIndex({ email: 1 }, { unique: true }),
      this.accounts.createIndex({ role: 1, disabled: 1 }, { name: "idx_admin_accounts_role_disabled" }),
      this.sessions.createIndex({ token: 1 }, { unique: true }),
      this.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);

    // Phase 7 Q7.2: backfill explicit default bootstrap admin to SUPER_ADMIN if role missing
    const defaultEmail = normalizeEmail(DEFAULT_ADMIN.email);
    if (defaultEmail) {
      await this.accounts.updateOne(
        { email: defaultEmail, $or: [{ role: { $exists: false } }, { role: null }] },
        { $set: { role: "SUPER_ADMIN", disabled: false, updatedAt: new Date() } },
      );
    }

    // Additive non-destructive LUDO 30X Phase 7 reporting indexes
    await Promise.all([
      this.database.collection("ludo30x_bets").createIndex(
        { status: 1, settledAt: -1 },
        { name: "idx_ludo30x_bets_status_settledAt" },
      ),
      this.database.collection("ludo30x_bets").createIndex(
        { isAutoRoll: 1, createdAt: -1 },
        { name: "idx_ludo30x_bets_isAutoRoll_createdAt" },
      ),
      this.database.collection("ludo30x_auto_rolls").createIndex(
        { status: 1, updatedAt: -1 },
        { name: "idx_ludo30x_autoroll_status_updatedAt" },
      ),
    ]).catch(() => {});
  }

  async seedDefaultAdmin() {
    const email = normalizeEmail(DEFAULT_ADMIN.email);
    if (!email || !DEFAULT_ADMIN.password) {
      return {
        seeded: false,
        email: null,
      };
    }
    const existing = await this.accounts.findOne({ email });

    if (existing) {
      return {
        seeded: false,
        email,
      };
    }

    const now = new Date();
    await this.accounts.insertOne({
      email,
      passwordHash: hashPassword(DEFAULT_ADMIN.password),
      displayName: DEFAULT_ADMIN.displayName,
      role: "SUPER_ADMIN",
      disabled: false,
      createdAt: now,
      updatedAt: now,
    });

    return {
      seeded: true,
      email,
    };
  }

  async login({ email, password }) {
    const normalizedEmail = normalizeEmail(email);
    if (
      !normalizedEmail ||
      typeof password !== "string" ||
      password.length === 0 ||
      password.length > 256
    ) {
      throw new HttpError(400, "INVALID_CREDENTIALS", "Email and password are required.");
    }

    const admin = await this.accounts.findOne({ email: normalizedEmail });
    if (!admin || !verifyPassword(password, admin.passwordHash)) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    if (admin.disabled === true) {
      throw new HttpError(403, "ACCOUNT_DISABLED", "Admin account is disabled.");
    }

    const now = new Date();
    const role = resolveAdminRole(admin.role);
    const token = createSessionToken();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    await Promise.all([
      this.sessions.insertOne({
        token,
        adminId: admin._id,
        email: admin.email,
        role,
        createdAt: now,
        expiresAt,
      }),
      this.accounts.updateOne({ _id: admin._id }, { $set: { lastLoginAt: now } }),
    ]);

    return {
      token,
      expiresAt,
      admin: publicAdmin({ ...admin, role }),
    };
  }

  async logout(token) {
    if (!token) {
      return { ok: true };
    }

    await this.sessions.deleteOne({ token });
    return { ok: true };
  }

  async resolveSession(token) {
    if (!token) {
      return null;
    }

    const session = await this.sessions.findOne({
      token,
      expiresAt: { $gt: new Date() },
    });

    if (!session) {
      return null;
    }

    const admin = await this.accounts.findOne({ _id: session.adminId });
    if (!admin || admin.disabled === true) {
      await this.sessions.deleteOne({ token });
      return null;
    }

    return {
      token,
      expiresAt: session.expiresAt,
      admin: publicAdmin(admin),
    };
  }

  async requireSession(token) {
    const session = await this.resolveSession(token);
    if (!session) {
      throw new HttpError(401, "UNAUTHORIZED", "Admin login required.");
    }
    return session;
  }
}

module.exports = {
  AdminAuthService,
  ADMIN_ACCOUNTS_COLLECTION,
  ADMIN_SESSIONS_COLLECTION,
  DEFAULT_ADMIN,
  hashPassword,
  verifyPassword,
};
