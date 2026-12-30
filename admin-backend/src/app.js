const express = require("express");
const { config } = require("./config/env");
const {
  createAdminAuthController,
  createRequireAdminAuth,
} = require("./controllers/adminAuthController");
const { createPlatformSettingsController } = require("./controllers/platformSettingsController");
const { createProfitLossController } = require("./controllers/profitLossController");
const { createRoundsController } = require("./controllers/roundsController");
const { createLudo30xAdminController } = require("./controllers/ludo30xAdminController");
const { createCorsMiddleware } = require("./middleware/cors");
const { errorHandler, notFoundHandler } = require("./middleware/errorHandler");
const { healthRouter } = require("./routes/healthRoutes");
const { createAdminAuthRouter } = require("./routes/adminAuthRoutes");
const { createPlatformSettingsRouter } = require("./routes/platformSettingsRoutes");
const { createProfitLossRouter } = require("./routes/profitLossRoutes");
const { createRoundsRouter } = require("./routes/roundsRoutes");
const { createLudo30xAdminRouter } = require("./routes/ludo30xAdminRoutes");
const { AdminAuthService } = require("./services/adminAuthService");
const { PlatformSettingsService } = require("./services/platformSettingsService");
const { ProfitLossService } = require("./services/profitLossService");
const { RoundsService } = require("./services/roundsService");
const { Ludo30xAuditLogService } = require("./services/ludo30x/ludo30xAuditLogService");
const { Ludo30xConfigService } = require("./services/ludo30x/ludo30xConfigService");
const { Ludo30xRoundsService } = require("./services/ludo30x/ludo30xRoundsService");
const { Ludo30xProfitLossService } = require("./services/ludo30x/ludo30xProfitLossService");
const { Ludo30xOpsService } = require("./services/ludo30x/ludo30xOpsService");

function createApp(database) {
  const app = express();
  const adminAuthService = new AdminAuthService(database);
  const platformSettingsService = new PlatformSettingsService(database);
  const roundsService = new RoundsService(database, platformSettingsService);
  const profitLossService = new ProfitLossService(database, platformSettingsService);
  const ludo30xAuditLogService = new Ludo30xAuditLogService(database);
  const ludo30xConfigService = new Ludo30xConfigService(database, ludo30xAuditLogService);
  const ludo30xRoundsService = new Ludo30xRoundsService(database, ludo30xConfigService);
  const ludo30xProfitLossService = new Ludo30xProfitLossService(
    database,
    ludo30xConfigService,
    ludo30xAuditLogService,
  );
  const ludo30xOpsService = new Ludo30xOpsService(
    database,
    ludo30xConfigService,
    ludo30xAuditLogService,
  );
  const roundsController = createRoundsController(roundsService);
  const profitLossController = createProfitLossController(profitLossService);
  const platformSettingsController = createPlatformSettingsController(platformSettingsService);
  const adminAuthController = createAdminAuthController(adminAuthService);
  const ludo30xAdminController = createLudo30xAdminController({
    configService: ludo30xConfigService,
    roundsService: ludo30xRoundsService,
    profitLossService: ludo30xProfitLossService,
    opsService: ludo30xOpsService,
    auditLogService: ludo30xAuditLogService,
  });
  const requireAdminAuth = createRequireAdminAuth(adminAuthService);

  app.disable("x-powered-by");
  if (process.env.TRUST_PROXY === "true") {
    app.set("trust proxy", 1);
  }
  app.use((request, response, next) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Referrer-Policy", "no-referrer");
    if (request.path.startsWith("/api/v1/admin")) {
      response.setHeader("Cache-Control", "no-store");
    }
    next();
  });
  app.use(createCorsMiddleware(config.corsOrigins));
  app.use(express.json({ limit: "32kb" }));

  const loginAttempts = new Map();
  const LOGIN_WINDOW_MS = 15 * 60 * 1000;
  const LOGIN_MAX_ATTEMPTS = 15;
  app.use("/api/v1/admin/auth/login", (request, response, next) => {
    if (request.method !== "POST") {
      return next();
    }
    const key = request.ip || "unknown";
    const now = Date.now();
    const record = loginAttempts.get(key);
    if (!record || now > record.resetAt) {
      if (loginAttempts.size > 5000) {
        for (const [k, v] of loginAttempts.entries()) {
          if (now > v.resetAt) loginAttempts.delete(k);
        }
      }
      loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
      return next();
    }
    if (record.count >= LOGIN_MAX_ATTEMPTS) {
      return response.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many login attempts. Please wait and try again.",
        },
      });
    }
    record.count += 1;
    return next();
  });

  app.use("/health", healthRouter);
  app.use("/api/v1/rounds", createRoundsRouter(roundsController));
  app.use("/api/v1/admin/auth", createAdminAuthRouter(adminAuthController, requireAdminAuth));
  app.use(
    "/api/v1/admin/profit-loss",
    requireAdminAuth,
    createProfitLossRouter(profitLossController),
  );
  app.use(
    "/api/v1/admin/settings",
    requireAdminAuth,
    createPlatformSettingsRouter(platformSettingsController),
  );
  app.use(
    "/api/v1/admin/ludo-30x",
    requireAdminAuth,
    createLudo30xAdminRouter(ludo30xAdminController),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

async function prepareAdminAuth(database) {
  const adminAuthService = new AdminAuthService(database);
  await adminAuthService.ensureIndexes();
  try {
    const matches = database.collection("matches");
    await Promise.all([
      matches.createIndex(
        { status: 1, updatedAt: -1 },
        { name: "idx_matches_status_updatedAt", background: true },
      ),
      matches.createIndex(
        { roomId: 1 },
        { name: "idx_matches_roomId", background: true },
      ),
    ]);
  } catch (error) {
    console.warn("Could not ensure matches indexes on startup:", error.message);
  }
  const seedResult = await adminAuthService.seedDefaultAdmin();
  if (seedResult.seeded) {
    console.log(`Seeded default admin account ${seedResult.email} into admin_accounts.`);
  }
  return adminAuthService;
}

module.exports = { createApp, prepareAdminAuth };
