const express = require("express");
const { requireRole } = require("../middleware/requireRole");

function createLudo30xAdminRouter(controller) {
  const router = express.Router();
  const ANY_ROLE = requireRole(["SUPER_ADMIN", "OPS", "FINANCE", "VIEWER"]);
  const OPS_OR_SUPER = requireRole(["SUPER_ADMIN", "OPS"]);
  const FINANCE_OR_SUPER = requireRole(["SUPER_ADMIN", "FINANCE"]);
  const NON_VIEWER = requireRole(["SUPER_ADMIN", "OPS", "FINANCE"]);

  // Configuration (Model 1 invariants + Q4 guard enforced inside service)
  router.get("/config", ANY_ROLE, controller.getConfig);
  router.get("/config/versions", ANY_ROLE, controller.listConfigVersions);
  router.put("/config", OPS_OR_SUPER, controller.updateConfig);

  // Live Monitoring, Rounds & Bets
  router.get("/live", ANY_ROLE, controller.getLiveState);
  router.get("/rounds", ANY_ROLE, controller.listRounds);
  router.get("/rounds/:roundId", ANY_ROLE, controller.getRoundDetail);
  router.get("/bets", ANY_ROLE, controller.listBets);

  // Profit & Loss & CSV Reports
  router.get("/profit-loss/summary", NON_VIEWER, controller.getProfitLossSummary);
  router.get("/reports/export", FINANCE_OR_SUPER, controller.exportReportCsv);

  // Auto Roll Ops
  router.get("/auto-rolls", ANY_ROLE, controller.listAutoRolls);
  router.post("/auto-rolls/:planId/stop", OPS_OR_SUPER, controller.stopAutoRoll);

  // Credit Outbox (423 LOCKED pending Q4) & Immutable Audit Logs
  router.get("/outbox", NON_VIEWER, controller.listOutbox);
  router.post("/outbox/:id/retry", OPS_OR_SUPER, controller.retryOutboxEntry);
  router.get("/audit-logs", NON_VIEWER, controller.listAuditLogs);

  return router;
}

module.exports = { createLudo30xAdminRouter };
