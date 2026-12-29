import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "./env";

type Upload = { url: string; headers: Record<string, string> };
type Download = { redirect: string } | { stream: ReadableStream; size: number };

export interface Storage {
  /** Where the client should PUT the bytes. */
  upload(file: { id: string; key: string; mime: string; size: number }): Promise<Upload>;
  size(key: string): Promise<number | null>;
  read(key: string): Promise<Uint8Array>;
  download(key: string, disposition: string, mime: string): Promise<Download>;
  remove(key: string): Promise<void>;
}

let client: S3Client | undefined;
const s3 = () => (client ??= new S3Client({
  region: env.s3.region, endpoint: env.s3.endpoint || undefined, forcePathStyle: !!env.s3.endpoint,
  credentials: { accessKeyId: env.s3.accessKeyId, secretAccessKey: env.s3.secretAccessKey },
  // Some S3-compatible services reject the SDK's newer default checksums.
  requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
}));

const remote: Storage = {
  async upload({ key, mime, size }) {
    const command = new PutObjectCommand({ Bucket: env.s3.bucket, Key: key, ContentType: mime, ContentLength: size, IfNoneMatch: "*" });
    // Length and "must not exist yet" are signed: the link cannot send another size or overwrite a finished upload.
    const url = await getSignedUrl(s3(), command, { expiresIn: 900, unhoistableHeaders: new Set(["if-none-match"]), signableHeaders: new Set(["host", "content-type", "content-length", "if-none-match"]) });
    return { url, headers: { "content-type": mime, "if-none-match": "*" } };
  },
  async size(key) {
    try { return (await s3().send(new HeadObjectCommand({ Bucket: env.s3.bucket, Key: key }))).ContentLength ?? null; } catch (error) {
      if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
      throw error;
    }
  },
  async read(key) { return (await s3().send(new GetObjectCommand({ Bucket: env.s3.bucket, Key: key }))).Body!.transformToByteArray(); },
  async download(key, disposition, mime) {
    const command = new GetObjectCommand({ Bucket: env.s3.bucket, Key: key, ResponseContentDisposition: disposition, ResponseContentType: mime });
    return { redirect: await getSignedUrl(s3(), command, { expiresIn: 300 }) };
  },
  async remove(key) { await s3().send(new DeleteObjectCommand({ Bucket: env.s3.bucket, Key: key })); },
};

/** Keys are generated here (workspace/uuid), never taken from a client; the check is a second lock on the same door. */
function locate(key: string) {
  const root = path.resolve(env.uploadDir);
  const file = path.resolve(root, key);
  if (!file.startsWith(root + path.sep)) throw new Error("Bad storage key");
  return file;
}

const local: Storage = {
  async upload({ id, mime }) { return { url: `${env.appUrl}/api/uploads/${id}`, headers: { "content-type": mime } }; },
  async size(key) { try { return (await stat(locate(key))).size; } catch { return null; } },
  read: (key) => readFile(locate(key)),
  async download(key) {
    const file = locate(key);
    return { stream: Readable.toWeb(createReadStream(file)) as unknown as ReadableStream, size: (await stat(file)).size };
  },
  async remove(key) { await rm(locate(key), { force: true }); },
};

export const storage = (): Storage => (env.storageDriver === "s3" ? remote : local);

export async function writeLocal(key: string, bytes: Uint8Array) {
  const file = locate(key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes, { flag: "wx" });
}
