import { S3Client } from "@aws-sdk/client-s3";

export const UPLOADS_BUCKET = "uploads";

let cachedClient: S3Client | null = null;

// NOTE: reads NEON_STORAGE_* rather than the AWS_* names Neon pulls, because
// Vercel's runtime sets its own AWS_* variables and those would win.
export function getStorage(): S3Client {
  if (cachedClient) return cachedClient;

  const accessKeyId = process.env.NEON_STORAGE_ACCESS_KEY_ID;
  const secretAccessKey = process.env.NEON_STORAGE_SECRET_ACCESS_KEY;
  const endpoint = process.env.NEON_STORAGE_ENDPOINT;
  const region = process.env.NEON_STORAGE_REGION;
  if (!accessKeyId || !secretAccessKey || !endpoint || !region) {
    throw new Error("NEON_STORAGE_* variables not configured");
  }

  cachedClient = new S3Client({
    credentials: { accessKeyId, secretAccessKey },
    endpoint,
    region,
    forcePathStyle: true,
  });
  return cachedClient;
}
