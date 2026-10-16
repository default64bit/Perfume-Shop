import pg from "pg";
import { HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";

const { Client } = pg;

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const config = useRuntimeConfig(event);
  const databaseUrl = config.databaseUrl as string;
  const s3Endpoint = config.s3.endpoint as string;
  const s3AccessKey = config.s3.accessKey as string;
  const s3SecretKey = config.s3.secretKey as string;
  const privateBucket = config.s3.privateBucket as string;
  const publicBucket = config.s3.publicBucket as string;

  if (!databaseUrl || !s3Endpoint || !s3AccessKey || !s3SecretKey || !privateBucket || !publicBucket) {
    throw createError({ statusCode: 503, statusMessage: "Service not ready" });
  }

  const database = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 2_000, application_name: "perfume-shop-readiness" });
  const storage = new S3Client({
    endpoint: s3Endpoint,
    region: (config.s3.region as string) || "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: s3AccessKey, secretAccessKey: s3SecretKey },
  });

  try {
    await database.connect();
    await database.query("SELECT 1");
    await storage.send(new HeadBucketCommand({ Bucket: privateBucket }));
    await storage.send(new HeadBucketCommand({ Bucket: publicBucket }));
    return { status: "ready" as const };
  } catch {
    // Do not expose endpoints, credentials, provider internals or database details via a public health route.
    throw createError({ statusCode: 503, statusMessage: "Service not ready" });
  } finally {
    await database.end().catch(() => undefined);
    storage.destroy();
  }
});
