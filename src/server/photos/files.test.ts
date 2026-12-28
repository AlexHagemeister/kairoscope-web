import { describe, expect, setSystemTime, afterEach, test } from "bun:test";
import { createPhotoFiles, photoFiles, storageRefusal } from "./files";

const env = {
  PHOTOS_S3_ENDPOINT: "https://storage.test/", PHOTOS_S3_REGION: "us-east-1", PHOTOS_S3_BUCKET: "photos",
  PHOTOS_S3_ACCESS_KEY_ID: "key", PHOTOS_S3_SECRET_ACCESS_KEY: "hunter2",
};
const file = { ownerId: "ada", id: "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11", copy: "full" } as const;
afterEach(() => void setSystemTime());

describe("links", () => {
  const files = createPhotoFiles(env);

  test("an upload link is signed for one file, its type, its size, and one use", async () => {
    const { url, headers } = await files.uploadLink(file, "image/heic", 5_000_000);
    const { pathname, searchParams } = new URL(url);
    expect(pathname).toBe(`/photos/ada/${file.id}/full`);
    expect(searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host;if-none-match");
    expect(searchParams.get("X-Amz-Expires")).toBe("3600");
    // The browser sets the size itself and will not let a page do it.
    expect(headers).toEqual({ "Content-Type": "image/heic", "If-None-Match": "*" });
    expect(url).not.toContain("hunter2");
    const other = await files.uploadLink(file, "image/heic", 5_000_001);
    expect(new URL(other.url).searchParams.get("X-Amz-Signature")).not.toBe(searchParams.get("X-Amz-Signature"));
  });

  test("a small copy's link stays the same for a while, and always has half an hour left", async () => {
    const small = { ...file, copy: "small" } as const;
    setSystemTime(new Date("2026-12-27T10:00:01Z"));
    const first = await files.downloadLink(small);
    setSystemTime(new Date("2026-12-27T10:29:59Z"));
    const second = await files.downloadLink(small);
    expect(second).toEqual(first);
    expect(second.until.getTime() - Date.now()).toBeGreaterThanOrEqual(1800_000);
    setSystemTime(new Date("2026-12-27T10:30:01Z"));
    expect((await files.downloadLink(small)).url).not.toBe(first.url);
  });

  test("a full-size link lasts five minutes", async () => {
    expect(new URL((await files.downloadLink(file)).url).searchParams.get("X-Amz-Expires")).toBe("300");
  });
});

test("a missing setting is named, and nothing else is said", () => {
  expect(() => createPhotoFiles({ ...env, PHOTOS_S3_REGION: "" })).toThrow("PHOTOS_S3_REGION is not set");
  expect(() => createPhotoFiles({ ...env, PHOTOS_S3_REGION: "" })).not.toThrow("hunter2");
  // Tests run without the env file, and importing the module must not need it.
  expect(() => photoFiles()).toThrow("is not set");
});

test("a built app opens storage only on the live site", () => {
  expect(storageRefusal("development", undefined)).toBeNull();
  expect(storageRefusal("production", "production")).toBeNull();
  for (const vercelEnv of [undefined, "", "preview"]) expect(storageRefusal("production", vercelEnv)).toContain("Refusing");
});

test("erasing in a bucket that is not there is not a success", async () => {
  const server = Bun.serve({ port: 0, fetch: () => new Response("<Code>NoSuchBucket</Code>", { status: 404 }) });
  try {
    const files = createPhotoFiles({ ...env, PHOTOS_S3_ENDPOINT: server.url.href });
    expect(await files.size(file)).toBeNull();
    await expect(files.erase(file)).rejects.toThrow("DELETE with 404 NoSuchBucket");
  } finally {
    await server.stop(true);
  }
});
