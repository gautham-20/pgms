// Cloudinary signed REST calls, using Node's built-in fetch and crypto.
const crypto = require("node:crypto");
const MAX_BYTES = 5 * 1024 * 1024;
const MIME = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

function error(message, status) {
  return Object.assign(new Error(message), { status });
}

function config() {
  const {
    CLOUDINARY_CLOUD_NAME: cloud,
    CLOUDINARY_API_KEY: key,
    CLOUDINARY_API_SECRET: secret,
  } = process.env;
  if (!cloud || !/^[a-zA-Z0-9_-]+$/.test(cloud) || !key || !secret) {
    throw error(
      "Photo uploads are not configured. You can submit without a photo.",
      503,
    );
  }
  return { cloud, key, secret };
}

function validateImage(data) {
  const match =
    typeof data === "string" &&
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match || match[2].length > Math.ceil(MAX_BYTES / 3) * 4)
    throw error("Choose a JPG, PNG or WebP photo up to 5 MB", 400);
  const bytes = Buffer.from(match[2], "base64");
  const format = match[1] === "jpeg" ? "jpg" : match[1];
  const valid =
    format === "jpg"
      ? bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
      : format === "png"
        ? bytes
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : bytes.toString("ascii", 0, 4) === "RIFF" &&
          bytes.toString("ascii", 8, 12) === "WEBP";
  if (!valid || bytes.length > MAX_BYTES)
    throw error("Invalid photo or file exceeds 5 MB", 400);
  return format;
}

function signature(params, secret) {
  const value = Object.keys(params)
    .sort()
    .map((key) => key + "=" + params[key])
    .join("&");
  return crypto
    .createHash("sha256")
    .update(value + secret)
    .digest("hex");
}

async function request(action, params, file) {
  const { cloud, key, secret } = config();
  const values = { ...params, timestamp: Math.floor(Date.now() / 1000) };
  const form = new FormData();
  for (const [name, value] of Object.entries(values))
    form.append(name, String(value));
  form.append("api_key", key);
  form.append("signature", signature(values, secret));
  if (file) form.append("file", file);
  let response;
  try {
    response = await fetch(
      "https://api.cloudinary.com/v1_1/" + cloud + "/image/" + action,
      {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(30000),
      },
    );
  } catch {
    throw error("Photo service unavailable. Please retry.", 502);
  }
  if (!response.ok)
    throw error(
      "Photo service rejected the request. Please check the image or Cloudinary settings.",
      502,
    );
  return response.json();
}

async function upload(data) {
  validateImage(data);
  const id = "pgms_complaint_" + crypto.randomUUID();
  const result = await request(
    "upload",
    {
      public_id: id,
      type: "authenticated",
      overwrite: "false",
      allowed_formats: "jpg,png,webp",
    },
    data,
  );
  if (
    result.public_id !== id ||
    !MIME[result.format] ||
    result.type !== "authenticated"
  ) {
    await remove(id).catch(() => {});
    throw error("Photo service returned an unexpected asset", 502);
  }
  return { image_public_id: id, image_format: result.format };
}

async function remove(id) {
  if (id)
    await request("destroy", {
      public_id: id,
      type: "authenticated",
      invalidate: "true",
    });
}

async function download(complaint) {
  const { cloud, secret } = config();
  if (
    !/^pgms_complaint_[a-f0-9-]{36}$/.test(complaint.image_public_id) ||
    !MIME[complaint.image_format]
  )
    throw error("Photo not found", 404);
  // Sign the exact image path; never return this signed URL to a browser.
  const path = complaint.image_public_id + "." + complaint.image_format;
  const sign = crypto
    .createHash("sha256")
    .update(path + secret)
    .digest("base64url")
    .slice(0, 8);
  let response;
  try {
    response = await fetch(
      "https://res.cloudinary.com/" +
        cloud +
        "/image/authenticated/s--" +
        sign +
        "--/" +
        path,
      {
        signal: AbortSignal.timeout(20000),
        redirect: "error",
      },
    );
  } catch (err) {
    console.error(
      "Cloudinary download error:",
      err.cause?.code || err.cause?.message || err.message,
    );

    throw error("", 502);
  }
  if (
    !response.ok ||
    response.headers.get("content-type")?.split(";")[0] !==
      MIME[complaint.image_format]
  )
    throw error("Could not load photo", 502);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw error("Photo exceeds size limit", 502);
  return { bytes, mime: MIME[complaint.image_format] };
}

module.exports = {
  upload,
  remove,
  download,
  validateImage,
  signature,
  MAX_BYTES,
};
