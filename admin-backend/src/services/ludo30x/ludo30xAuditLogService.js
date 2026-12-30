const crypto = require("node:crypto");

const COLLECTION = "admin_audit_logs";

class Ludo30xAuditLogService {
  constructor(database) {
    this.collection = database.collection(COLLECTION);
  }

  async recordAudit({
    admin,
    action,
    targetType,
    targetId,
    before = null,
    after = null,
    reason,
    ip = null,
  }) {
    const cleanReason = String(reason || "").trim();
    if (cleanReason.length < 3) {
      throw new Error("Audit reason must be at least 3 characters.");
    }

    const doc = {
      _id: `aud_${crypto.randomBytes(8).toString("hex")}`,
      adminId: String(admin?.id || "unknown"),
      adminEmail: String(admin?.email || "unknown"),
      role: String(admin?.role || "VIEWER"),
      action: String(action),
      targetType: String(targetType),
      targetId: String(targetId),
      before,
      after,
      reason: cleanReason.slice(0, 300),
      ip: ip ? String(ip) : null,
      createdAt: new Date(),
    };

    await this.collection.insertOne(doc);
    return doc;
  }

  async listAuditLogs({ targetType = null, adminId = null, page = 1, limit = 50 } = {}) {
    const filter = {};
    if (targetType) filter.targetType = String(targetType);
    if (adminId) filter.adminId = String(adminId);

    const safePage = Math.max(1, Math.trunc(Number(page) || 1));
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 50)));
    const skip = (safePage - 1) * safeLimit;

    const [rows, total] = await Promise.all([
      this.collection
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .toArray(),
      this.collection.countDocuments(filter),
    ]);

    return {
      data: rows.map((row) => ({
        id: String(row._id),
        adminId: row.adminId,
        adminEmail: row.adminEmail,
        role: row.role,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        before: row.before ?? null,
        after: row.after ?? null,
        reason: row.reason,
        ip: row.ip ?? null,
        createdAt: row.createdAt,
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }
}

module.exports = { Ludo30xAuditLogService };
