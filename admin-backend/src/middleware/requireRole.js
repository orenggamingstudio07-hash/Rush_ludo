const { HttpError } = require("../errors/httpError");

const ADMIN_ROLES = Object.freeze(["SUPER_ADMIN", "OPS", "FINANCE", "VIEWER"]);

const ROLE_PERMISSIONS = Object.freeze({
  SUPER_ADMIN: Object.freeze([
    "ludo30x:read",
    "ludo30x:config:write",
    "ludo30x:autoroll:stop",
    "ludo30x:pnl:read",
    "ludo30x:reports:export",
    "ludo30x:outbox:read",
    "ludo30x:outbox:retry",
    "ludo30x:audit:read",
  ]),
  OPS: Object.freeze([
    "ludo30x:read",
    "ludo30x:config:write",
    "ludo30x:autoroll:stop",
    "ludo30x:pnl:read",
    "ludo30x:outbox:read",
    "ludo30x:outbox:retry",
    "ludo30x:audit:read",
  ]),
  FINANCE: Object.freeze([
    "ludo30x:read",
    "ludo30x:pnl:read",
    "ludo30x:reports:export",
    "ludo30x:outbox:read",
    "ludo30x:audit:read",
  ]),
  VIEWER: Object.freeze([
    "ludo30x:read",
  ]),
});

function resolveAdminRole(rawRole) {
  const normalized = String(rawRole || "").trim().toUpperCase();
  if (normalized === "ADMIN" || normalized === "SUPER_ADMIN") {
    return "SUPER_ADMIN";
  }
  if (ADMIN_ROLES.includes(normalized)) {
    return normalized;
  }
  // Fail-closed conservative default per Q7.2 for unassigned legacy accounts
  return "VIEWER";
}

function permissionsForRole(role) {
  const resolved = resolveAdminRole(role);
  return [...(ROLE_PERMISSIONS[resolved] || ROLE_PERMISSIONS.VIEWER)];
}

function requireRole(allowedRoles) {
  const allowedSet = new Set(allowedRoles.map((r) => resolveAdminRole(r)));

  return function enforceRole(request, _response, next) {
    const role = resolveAdminRole(request.admin?.role);
    if (!allowedSet.has(role)) {
      return next(
        new HttpError(
          403,
          "FORBIDDEN",
          `Role ${role} is not authorized to perform this LUDO 30X admin action.`,
        ),
      );
    }
    return next();
  };
}

module.exports = {
  ADMIN_ROLES,
  ROLE_PERMISSIONS,
  resolveAdminRole,
  permissionsForRole,
  requireRole,
};
