// Where photo files live: a private bucket in Neon's object storage, which
// speaks S3. The only code that knows this, so the store can change. Files go
// straight between the phone and the bucket on links signed here.

import { AwsClient } from "aws4fetch";
import type { PhotoCopy, PhotoType } from "@/core/photo";

export interface PhotoFile {
  ownerId: string;
  id: string;
  copy: PhotoCopy;
}

export interface UploadLink {
  copy: PhotoCopy;
  url: string;
  method: "PUT";
  /** To send exactly as they are, or storage refuses the file. */
  headers: Record<string, string>;
}

export interface PhotoFiles {
  /** Works until the file is there, for this file, of this kind and size, for UPLOAD_LINK_SECONDS. */
  uploadLink(file: PhotoFile, type: PhotoType, bytes: number): Promise<UploadLink>;
  downloadLink(file: PhotoFile): Promise<{ url: string; until: Date }>;
  /** How big a file is, or null when it is not there. */
  size(file: PhotoFile): Promise<number | null>;
  /** Succeeds when the file is gone, whether or not it was there. */
  erase(file: PhotoFile, signal?: AbortSignal): Promise<void>;
}

/** Long enough for a large photo on a poor connection. */
export const UPLOAD_LINK_SECONDS = 3600;
const FULL_LINK_SECONDS = 300;
/**
 * A link to a small copy stays the same for half an hour, so a browser can use
 * the copy it has and not load it again. Sending files is what the storage
 * plan runs out of first. It works for 30 to 60 minutes after it is given.
 */
const SMALL_LINK_SECONDS = 3600;
const SMALL_LINK_SAME_FOR = 1800;

export interface PhotoStorageEnv {
  PHOTOS_S3_ENDPOINT?: string;
  PHOTOS_S3_REGION?: string;
  PHOTOS_S3_BUCKET?: string;
  PHOTOS_S3_ACCESS_KEY_ID?: string;
  PHOTOS_S3_SECRET_ACCESS_KEY?: string;
}

/** The bucket's address, and a client that signs requests to it. */
export function openBucket(env: PhotoStorageEnv) {
  const need = (name: keyof PhotoStorageEnv) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  // The bucket goes in the path. Neon has no address per bucket.
  const address = `${need("PHOTOS_S3_ENDPOINT").replace(/\/+$/, "")}/${need("PHOTOS_S3_BUCKET")}`;
  const client = new AwsClient({
    accessKeyId: need("PHOTOS_S3_ACCESS_KEY_ID"),
    secretAccessKey: need("PHOTOS_S3_SECRET_ACCESS_KEY"),
    region: need("PHOTOS_S3_REGION"),
    service: "s3",
    // Storage answers 503 when it is busy. Tries again after 50 and 100 ms or so.
    retries: 2,
  });
  return { address, client };
}

export function createPhotoFiles(env: PhotoStorageEnv): PhotoFiles {
  const { address, client } = openBucket(env);
  const urlOf = ({ ownerId, id, copy }: PhotoFile) => `${address}/${encodeURIComponent(ownerId)}/${id}/${copy}`;

  async function sign(url: string, method: string, seconds: number, headers: Record<string, string>, from?: Date) {
    const target = new URL(url);
    target.searchParams.set("X-Amz-Expires", String(seconds));
    const datetime = from?.toISOString().replace(/[:-]|\.\d{3}/g, "");
    // allHeaders, because it otherwise leaves the kind and the size out of what is signed.
    const signed = await client.sign(target.href, { method, headers, aws: { signQuery: true, allHeaders: true, datetime } });
    return signed.url;
  }
  /** Null when the file is not there. Erasing a missing file is fine, so there a 404 is a missing bucket. */
  async function ask(method: "HEAD" | "DELETE", file: PhotoFile, signal = AbortSignal.timeout(8000)) {
    const response = await client.fetch(urlOf(file), { method, signal });
    if (response.ok) return response;
    if (response.status === 404 && method === "HEAD") return null;
    const code = /<Code>(\w+)<\/Code>/.exec(await response.text())?.[1];
    // Names no file, since this is logged.
    throw new Error(`Photo storage answered ${method} with ${response.status} ${code ?? ""}`.trim());
  }

  return {
    async uploadLink(file, type, bytes) {
      // If-None-Match: * is refused once the file is there, so a link cannot replace a photo. Neon
      // does not hold to it while two uploads of the same file overlap: both work, and one stays.
      const headers = { "Content-Type": type, "If-None-Match": "*" };
      const url = await sign(urlOf(file), "PUT", UPLOAD_LINK_SECONDS, { ...headers, "Content-Length": String(bytes) });
      return { copy: file.copy, url, method: "PUT", headers };
    },
    async downloadLink(file) {
      if (file.copy === "full") {
        const until = new Date(Date.now() + FULL_LINK_SECONDS * 1000);
        return { url: await sign(urlOf(file), "GET", FULL_LINK_SECONDS, {}), until };
      }
      const step = SMALL_LINK_SAME_FOR * 1000;
      const from = new Date(Math.floor(Date.now() / step) * step);
      const cache = `private, max-age=${SMALL_LINK_SECONDS}, immutable`;
      const url = `${urlOf(file)}?response-cache-control=${encodeURIComponent(cache)}`;
      return {
        url: await sign(url, "GET", SMALL_LINK_SECONDS, {}, from),
        until: new Date(from.getTime() + SMALL_LINK_SECONDS * 1000),
      };
    },
    async size(file) {
      const response = await ask("HEAD", file);
      if (!response) return null;
      const length = Number(response.headers.get("content-length") ?? NaN);
      if (!Number.isSafeInteger(length)) throw new Error("Photo storage did not say how big a file is");
      return length;
    },
    async erase(file, signal) {
      await ask("DELETE", file, signal);
    },
  };
}


/**
 * Why the app may not open the bucket, or null when it may. A built app off
 * Vercel (`next start`) loads .env.production.local, which names production's.
 */
export function storageRefusal(nodeEnv: string | undefined, vercelEnv: string | undefined): string | null {
  if (nodeEnv !== "production" || vercelEnv === "production") return null;
  return "Refusing to open photo storage: a built app opens it only on the live site.";
}

let live: PhotoFiles | undefined;
/** Lazy, like the database: importing this reads no environment variable. */
export function photoFiles(): PhotoFiles {
  if (!live) {
    const refusal = storageRefusal(process.env.NODE_ENV, process.env.VERCEL_ENV);
    if (refusal) throw new Error(refusal);
    live = createPhotoFiles(process.env as PhotoStorageEnv);
  }
  return live;
}
