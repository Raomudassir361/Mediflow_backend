import { cloudinary } from "../config/cloudinary.js";
import { ApiError } from "../utils/ApiError.js";
import { env } from "../config/env.js";

export async function uploadImage(file) {
  if (!file) throw new ApiError(400, "Image file is required");
  if (!process.env.CLOUDINARY_CLOUD_NAME) {
    throw new ApiError(503, "Image upload is not configured");
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "mediflow/images", resource_type: "image" },
      (error, result) => error ? reject(error) : resolve({
        url: result.secure_url,
        publicId: result.public_id
      })
    );
    stream.end(file.buffer);
  });
}

export async function uploadPrescription(file) {
  if (!file) throw new ApiError(400, "Prescription file is required");
  if (!process.env.CLOUDINARY_CLOUD_NAME) throw new ApiError(503, "Upload is not configured");
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "mediflow/private/prescriptions", resource_type: "auto", type: "authenticated" },
      (error, result) => error ? reject(error) : resolve({
        publicId: result.public_id,
        signedUrl: cloudinary.utils.private_download_url(result.public_id, result.format, {
          resource_type: "image",
          type: "authenticated",
          expires_at: Math.floor(Date.now() / 1000) + 15 * 60
        })
      })
    );
    stream.end(file.buffer);
  });
}

export function signPrescriptionFile(reference, ttlSeconds = env.SIGNED_URL_TTL_SECONDS) {
  if (!reference) throw new ApiError(400, "Prescription reference is required");
  if (!process.env.CLOUDINARY_CLOUD_NAME) throw new ApiError(503, "Upload is not configured");
  const publicId = typeof reference === "string"
    ? reference
    : reference.publicId || reference.id;
  if (!publicId) throw new ApiError(400, "Prescription reference is invalid");
  const type = typeof reference === "object" && reference.type === "pdf"
    ? "pdf"
    : String(publicId).toLowerCase().endsWith(".pdf") ? "pdf" : "image";
  const format = type === "pdf" ? "pdf" : "jpg";
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const url = cloudinary.utils.private_download_url(publicId, format, {
    resource_type: "image",
    type: "authenticated",
    expires_at: expiresAt
  });
  return { type, url, expiresAt: new Date(expiresAt * 1000).toISOString() };
}
