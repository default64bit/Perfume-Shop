import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export type StorageBucket = "private" | "public";

/**
 * The few object-store operations the admin media pipeline needs, behind one seam so services are
 * tested with an in-memory store and run against RustFS (S3-compatible) in the app.
 */
export interface ObjectStorage {
  put(bucket: StorageBucket, key: string, body: Buffer, contentType: string): Promise<void>;
  get(bucket: StorageBucket, key: string): Promise<Buffer>;
  copy(from: { bucket: StorageBucket; key: string }, to: { bucket: StorageBucket; key: string }): Promise<void>;
  remove(bucket: StorageBucket, key: string): Promise<void>;
}

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  accessKey: string;
  secretKey: string;
  privateBucket: string;
  publicBucket: string;
}

export function createS3Storage(config: S3StorageConfig): ObjectStorage {
  // Path-style addressing: RustFS is reached by service name, not a bucket subdomain.
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: true,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
  });
  const bucketName = (bucket: StorageBucket) => (bucket === "private" ? config.privateBucket : config.publicBucket);
  return {
    async put(bucket, key, body, contentType) {
      await client.send(new PutObjectCommand({ Bucket: bucketName(bucket), Key: key, Body: body, ContentType: contentType }));
    },
    async get(bucket, key) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucketName(bucket), Key: key }));
      return Buffer.from(await result.Body!.transformToByteArray());
    },
    async copy(from, to) {
      await client.send(
        new CopyObjectCommand({ Bucket: bucketName(to.bucket), Key: to.key, CopySource: `${bucketName(from.bucket)}/${encodeURIComponent(from.key).replaceAll("%2F", "/")}` }),
      );
    },
    async remove(bucket, key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucketName(bucket), Key: key }));
    },
  };
}

let storage: ObjectStorage | undefined;

/** The app's object store, built once from the runtime S3 settings (least-privilege identity, never the RustFS root keys). */
export function useObjectStorage(): ObjectStorage {
  if (!storage) {
    const { s3 } = useRuntimeConfig();
    storage = createS3Storage(s3 as S3StorageConfig);
  }
  return storage;
}
