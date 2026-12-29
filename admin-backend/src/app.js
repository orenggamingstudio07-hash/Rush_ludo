const express = require("express");
const { config } = require("./config/env");
const {
  createAdminAuthController,
  createRequireAdminAuth,
} = require("./controllers/adminAuthController");
const { createPlatformSettingsController } = require("./controllers/platformSettingsController");
const { createProfitLossController } = require("./controllers/profitLossController");
const { createRoundsController } = require("./controllers/roundsController");
const { createCorsMiddleware } = require("./middleware/cors");
const { errorHandler, notFoundHandler } = require("./middleware/errorHandler");
const { healthRouter } = require("./routes/healthRoutes");
const { createAdminAuthRouter } = require("./routes/adminAuthRoutes");
const { createPlatformSettingsRouter } = require("./routes/platformSettingsRoutes");
const { createProfitLossRouter } = require("./routes/profitLossRoutes");
const { createRoundsRouter } = require("./routes/roundsRoutes");
const { AdminAuthService } = require("./services/adminAuthService");
const { PlatformSettingsService } = require("./services/platformSettingsService");
const { ProfitLossService } = require("./services/profitLossService");
const { RoundsService } = require("./services/roundsService");

function createApp(database) {
  const app = express();
  const adminAuthService = new AdminAuthService(database);
  const platformSettingsService = new PlatformSettingsService(database);
  const roundsService = new RoundsService(database, platformSettingsService);
  const profitLossService = new ProfitLossService(database, platformSettingsService);
  const roundsController = createRoundsController(roundsService);
  const profitLossController = createProfitLossController(profitLossService);
  const platformSettingsController = createPlatformSettingsController(platformSettingsService);
  const adminAuthController = createAdminAuthController(adminAuthService);
  const requireAdminAuth = createRequireAdminAuth(adminAuthService);

  app.disable("x-powered-by");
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
