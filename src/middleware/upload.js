import multer from "multer";
import { ApiError } from "../utils/ApiError.js";

const storage = multer.memoryStorage();

export function imageUpload(fieldName = "image") {
  return multer({
    storage,
    limits: { fileSize: 2 * 1024 * 1024 },
    fileFilter(req, file, callback) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
        return callback(new ApiError(400, "Only jpg, png and webp images are allowed"));
      }
      callback(null, true);
    }
  }).single(fieldName);
}

export function prescriptionUpload(fieldName = "prescription") {
  return multer({
    storage,
    limits: { fileSize: 2 * 1024 * 1024 },
    fileFilter(req, file, callback) {
      if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.mimetype)) {
        return callback(new ApiError(400, "Only jpg, png, webp and pdf prescription files are allowed"));
      }
      callback(null, true);
    }
  }).single(fieldName);
}
