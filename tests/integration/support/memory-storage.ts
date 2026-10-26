import type { ObjectStorage, StorageBucket } from "../../../server/utils/object-storage";

/** An in-memory object store for service tests: a map of `bucket/key` to bytes, plus a record of every call. */
export class MemoryStorage implements ObjectStorage {
  readonly objects = new Map<string, { body: Buffer; contentType?: string }>();
  failNextPut = false;
  private id = (bucket: StorageBucket, key: string) => `${bucket}/${key}`;

  async put(bucket: StorageBucket, key: string, body: Buffer, contentType: string) {
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new Error("storage unavailable");
    }
    this.objects.set(this.id(bucket, key), { body, contentType });
  }
  async get(bucket: StorageBucket, key: string) {
    const object = this.objects.get(this.id(bucket, key));
    if (!object) throw new Error("NoSuchKey");
    return object.body;
  }
  async copy(from: { bucket: StorageBucket; key: string }, to: { bucket: StorageBucket; key: string }) {
    const object = this.objects.get(this.id(from.bucket, from.key));
    if (!object) throw new Error("NoSuchKey");
    this.objects.set(this.id(to.bucket, to.key), object);
  }
  async remove(bucket: StorageBucket, key: string) {
    this.objects.delete(this.id(bucket, key));
  }
  has(bucket: StorageBucket, key: string) {
    return this.objects.has(this.id(bucket, key));
  }
  keys(bucket: StorageBucket) {
    return [...this.objects.keys()].filter((id) => id.startsWith(`${bucket}/`)).map((id) => id.slice(bucket.length + 1));
  }
}
