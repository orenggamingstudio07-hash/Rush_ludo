const { HttpError } = require("../errors/httpError");

function notFoundHandler(request, response, next) {
  next(new HttpError(404, "NOT_FOUND", "Route not found."));
}

function errorHandler(error, request, response, next) {
  if (response.headersSent) {
    next(error);
    return;
  }

  const isHttpError = error instanceof HttpError;
  const isTooLarge = error?.type === "entity.too.large" || error?.status === 413 || error?.statusCode === 413;
  const isBadJson = error instanceof SyntaxError && (error?.status === 400 || error?.statusCode === 400);

  let status = 500;
  let code = "INTERNAL_SERVER_ERROR";
  let message = "An unexpected error occurred.";

  if (isHttpError) {
    status = error.status;
    code = error.code;
    message = error.message;
  } else if (isTooLarge) {
    status = 413;
    code = "PAYLOAD_TOO_LARGE";
    message = "Request payload exceeds the maximum allowed size.";
  } else if (isBadJson) {
    status = 400;
    code = "INVALID_JSON";
    message = "Malformed JSON request body.";
  } else {
    console.error(error);
  }

  if (request.path === "/api/v1/rounds/ludo/single") {
    const { renderErrorHtml } = require("../services/roundsService");
    response.status(status).type("html").send(renderErrorHtml(status, message));
    return;
  }

  const body = {
    error: {
      code,
      message,
    },
  };

  if (isHttpError && error.details !== undefined) {
    body.error.details = error.details;
  }

  response.status(status).json(body);
}

module.exports = { errorHandler, notFoundHandler };
