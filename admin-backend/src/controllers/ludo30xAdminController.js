const { HttpError } = require("../errors/httpError");

function parseOptionalDate(value, name, { endOfDay = false } = {}) {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const suffix = endOfDay ? "T23:59:59.999+05:30" : "T00:00:00.000+05:30";
    const parsed = new Date(`${str}${suffix}`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) {
    throw new HttpError(400, "INVALID_DATE", `${name} must be a valid YYYY-MM-DD or ISO-8601 date.`);
  }
  return parsed;
}

function parseDateRange(fromRaw, toRaw) {
  const from = parseOptionalDate(fromRaw, "from");
  const to = parseOptionalDate(toRaw, "to", { endOfDay: true });
  if (from && to && from > to) {
    throw new HttpError(400, "INVALID_DATE_RANGE", "from date cannot be later than to date.");
  }
  return { from, to };
}

function parseIntParam(value, defaultVal, min = 1, max = 100) {
  if (value === undefined || value === null || value === "") {
    return defaultVal;
  }
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new HttpError(400, "INVALID_PAGINATION", `Query parameter must be an integer between ${min} and ${max}.`);
  }
  return num;
}

function createLudo30xAdminController({
  configService,
  roundsService,
  profitLossService,
  opsService,
  auditLogService,
}) {
  return {
    async getConfig(request, response, next) {
      try {
        const config = await configService.getActiveConfig(request.query.tableId || "main");
        response.json(config);
      } catch (error) {
        next(error);
      }
    },

    async listConfigVersions(request, response, next) {
      try {
        const page = parseIntParam(request.query.page, 1, 1, 10000);
        const limit = parseIntParam(request.query.limit, 20, 1, 100);
        const result = await configService.listVersions(request.query.tableId || "main", page, limit);
        response.json(result);
      } catch (error) {
        next(error);
      }
    },

    async updateConfig(request, response, next) {
      try {
        const updated = await configService.publishConfigUpdate({
          tableId: request.body?.tableId || request.query.tableId || "main",
          patch: request.body || {},
          admin: request.admin,
          ip: request.ip,
        });
        response.json(updated);
      } catch (error) {
        next(error);
      }
    },

    async getLiveState(request, response, next) {
      try {
        const state = await roundsService.getLiveState(request.query.tableId || "main");
        response.json(state);
      } catch (error) {
        next(error);
      }
    },

    async listRounds(request, response, next) {
      try {
        const page = parseIntParam(request.query.page, 1, 1, 10000);
        const limit = parseIntParam(request.query.limit, 25, 1, 100);
        const { from, to } = parseDateRange(request.query.from, request.query.to);
        const result = await roundsService.listRounds({
          tableId: request.query.tableId || "main",
          status: request.query.status || null,
          crownOnly: request.query.crownOnly === "true",
          from,
          to,
          page,
          limit,
        });
        response.json(result);
      } catch (error) {
        next(error);
      }
    },

    async getRoundDetail(request, response, next) {
      try {
        const redactUser = request.admin?.role === "VIEWER";
        const detail = await roundsService.getRoundDetail(request.params.roundId, { redactUser });
        response.json(detail);
      } catch (error) {
        next(error);
      }
    },

    async listBets(request, response, next) {
      try {
        const page = parseIntParam(request.query.page, 1, 1, 10000);
        const limit = parseIntParam(request.query.limit, 25, 1, 100);
        const { from, to } = parseDateRange(request.query.from, request.query.to);
        const isAutoRoll =
          request.query.isAutoRoll === "true"
            ? true
            : request.query.isAutoRoll === "false"
              ? false
              : null;
        const redactUser = request.admin?.role === "VIEWER";
        if (redactUser && request.query.userId) {
          throw new HttpError(403, "FORBIDDEN", "VIEWER role cannot search or filter bet slips by userId.");
        }

        const result = await roundsService.listBets({
          tableId: request.query.tableId || "main",
          roundId: request.query.roundId || null,
          userId: request.query.userId || null,
          status: request.query.status || null,
          isAutoRoll,
          from,
          to,
          page,
          limit,
          redactUser,
        });
        response.json(result);
      } catch (error) {
        next(error);
      }
    },

    async getProfitLossSummary(request, response, next) {
      try {
        const { from, to } = parseDateRange(request.query.from, request.query.to);
        const summary = await profitLossService.getSummary({
          tableId: request.query.tableId || "main",
          from,
          to,
          operatorId: request.query.operatorId || "all",
        });
        response.json(summary);
      } catch (error) {
        next(error);
      }
    },

    async exportReportCsv(request, response, next) {
      try {
        const { from, to } = parseDateRange(request.query.from, request.query.to);
        const reportType = String(request.query.type || "pnl").toLowerCase();
        const csv = await profitLossService.exportCsv({
          type: reportType,
          tableId: request.query.tableId || "main",
          from,
          to,
          operatorId: request.query.operatorId || "all",
          admin: request.admin,
          ip: request.ip,
        });
        response.setHeader("Content-Type", "text/csv; charset=utf-8");
        response.setHeader("Content-Disposition", `attachment; filename="ludo30x-${reportType}.csv"`);
        response.send(csv);
      } catch (error) {
        next(error);
      }
    },

    async listAutoRolls(request, response, next) {
      try {
        const page = parseIntParam(request.query.page, 1, 1, 10000);
        const limit = parseIntParam(request.query.limit, 25, 1, 100);
        const redactUser = request.admin?.role === "VIEWER";
        if (redactUser && request.query.userId) {
          throw new HttpError(403, "FORBIDDEN", "VIEWER role cannot search or filter Auto Roll plans by userId.");
        }
        const result = await opsService.listAutoRolls({
          tableId: request.query.tableId || "main",
          status: request.query.status || null,
          userId: request.query.userId || null,
          page,
          limit,
          redactUser,
        });
        response.json(result);
      } catch (error) {
        next(error);
      }
    },

    async stopAutoRoll(request, response, next) {
      try {
        const result = await opsService.stopAutoRollPlan({
          planId: request.params.planId,
          reason: request.body?.reason,
          admin: request.admin,
          ip: request.ip,
        });
        response.json(result);
      } catch (error) {
        next(error);
      }
    },

    async listOutbox(request, response, next) {
      try {
        const page = parseIntParam(request.query.page, 1, 1, 10000);
        const limit = parseIntParam(request.query.limit, 25, 1, 100);
        const result = await opsService.listOutbox({
          tableId: request.query.tableId || "main",
          status: request.query.status || null,
          page,
          limit,
        });
        response.json(result);
      } catch (error) {
        next(error);
      }
    },

    async retryOutboxEntry(request, response, next) {
      try {
        const result = await opsService.retryOutboxEntry({
          id: request.params.id,
          tableId: request.query.tableId || "main",
          admin: request.admin,
          ip: request.ip,
        });
        response.json(result);
      } catch (error) {
        next(error);
      }
    },

    async listAuditLogs(request, response, next) {
      try {
        const page = parseIntParam(request.query.page, 1, 1, 10000);
        const limit = parseIntParam(request.query.limit, 50, 1, 100);
        const result = await auditLogService.listAuditLogs({
          targetType: request.query.targetType || null,
          adminId: request.query.adminId || null,
          page,
          limit,
        });
        response.json(result);
      } catch (error) {
        next(error);
      }
    },
  };
}

module.exports = { createLudo30xAdminController };
