import mongoose from "mongoose";
import multer from "multer";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

export function notFound(req, res) {
  res.status(404).json({ message: "Route not found", errors: {} });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  let statusCode = error.statusCode || 500;
  let message = error.message || "Internal server error";
  let errors = error.errors || {};

  if (error instanceof mongoose.Error.ValidationError) {
    statusCode = 400;
    message = "Validation failed";
    errors = Object.fromEntries(Object.entries(error.errors).map(([key, value]) => [key, value.message]));
  } else if (error instanceof multer.MulterError) {
    statusCode = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    message = error.code === "LIMIT_UNEXPECTED_FILE"
      ? "Unexpected file field"
      : error.code === "LIMIT_FILE_SIZE"
        ? "Uploaded file exceeds the size limit"
        : "Invalid file upload";
    errors = error.field ? { [error.field]: message } : {};
  } else if (error?.code === 11000) {
    statusCode = 409;
    message = "A record with this value already exists";
  } else if (statusCode === 500) {
    message = "Internal server error";
  }

  res.status(statusCode).json({
    message,
    errors,
    ...(env.NODE_ENV === "development" && statusCode === 500 ? { stack: error.stack } : {})
  });
}
