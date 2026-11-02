// @vitest-environment node
import { PutObjectCommand, S3Client, type CopyObjectCommand, type DeleteObjectCommand, type GetObjectCommand } from "@aws-sdk/client-s3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createS3Storage } from "../../../server/utils/object-storage";

const config = { endpoint: "http://rustfs:9000", region: "us-east-1", accessKey: "k", secretKey: "s", privateBucket: "perfume-private", publicBucket: "perfume-public" };

describe("createS3Storage", () => {
  // Created per test: the suite restores spies between tests.
  let send: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    send = vi.spyOn(S3Client.prototype, "send");
  });

  it("writes to the bucket the logical name maps to, with the content type", async () => {
    send.mockResolvedValue({} as never);
    await createS3Storage(config).put("private", "staging/a.jpg", Buffer.from("x"), "image/jpeg");
    const command = send.mock.calls[0]![0] as PutObjectCommand;
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({ Bucket: "perfume-private", Key: "staging/a.jpg", ContentType: "image/jpeg" });
  });

  it("copies between buckets with a slash-preserving source", async () => {
    send.mockResolvedValue({} as never);
    await createS3Storage(config).copy({ bucket: "private", key: "staging/a b.jpg" }, { bucket: "public", key: "images/b.jpg" });
    const command = send.mock.calls[0]![0] as CopyObjectCommand;
    expect(command.input).toMatchObject({ Bucket: "perfume-public", Key: "images/b.jpg", CopySource: "perfume-private/staging/a%20b.jpg" });
  });

  it("reads an object's bytes and deletes by bucket and key", async () => {
    send.mockResolvedValueOnce({ Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } } as never).mockResolvedValueOnce({} as never);
    const storage = createS3Storage(config);
    expect([...(await storage.get("public", "images/b.jpg"))]).toEqual([1, 2, 3]);
    expect((send.mock.calls[0]![0] as GetObjectCommand).input).toMatchObject({ Bucket: "perfume-public", Key: "images/b.jpg" });
    await storage.remove("private", "staging/a.jpg");
    expect((send.mock.calls[1]![0] as DeleteObjectCommand).input).toMatchObject({ Bucket: "perfume-private", Key: "staging/a.jpg" });
  });
});
