// Looks after a photo bucket. It prints counts and sizes, never a file's name.
//
//   bun run photos:usage        how much development stores
//   bun run photos:usage:prod   how much PRODUCTION stores
//   bun run photos:origin:prod  lets only the live site's pages use PRODUCTION's
//                               links from a browser. Run once per bucket.
//
// The keys come only from the target's own file, never from the environment.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { openBucket, type PhotoStorageEnv } from "@/server/photos/files";
import { parseTarget } from "./migration-target";

const SITE = "https://kairoscope.alexhagemeister.dev";
const USAGE = "Usage: bun --no-env-file scripts/photo-storage.ts <usage|origin> <dev|prod>";
/** What Neon's Free plan holds, and where CLAUDE.md says to tell Alex. */
const PLAN_BYTES = 5e9;
const TELL_ALEX_BYTES = 3e9;

async function main() {
  const [job, name] = process.argv.slice(2);
  const target = parseTarget(name);
  if (!target || (job !== "usage" && job !== "origin")) throw new Error(USAGE);
  const envFile = path.join(import.meta.dirname, "..", target.envFile);
  if (!existsSync(envFile)) throw new Error(`Missing ${target.envFile}. See .env.example.`);
  const bucket = openBucket(parseEnv(readFileSync(envFile, "utf8")) as PhotoStorageEnv);
  console.log(`Target: ${target.label} photos`);
  await (job === "usage" ? usage(bucket) : allowOnlySite(bucket));
}

type Bucket = ReturnType<typeof openBucket>;

async function ask({ address, client }: Bucket, query: string, init: RequestInit = {}) {
  const response = await client.fetch(`${address}?${query}`, init);
  const body = await response.text();
  if (response.ok) return body;
  throw new Error(`Photo storage answered ${response.status} ${/<Code>(\w+)</.exec(body)?.[1] ?? ""}`.trim());
}

async function usage(bucket: Bucket) {
  const total = { full: { count: 0, bytes: 0 }, small: { count: 0, bytes: 0 }, other: { count: 0, bytes: 0 } };
  let after = "";
  do {
    const page = await ask(bucket, `list-type=2${after && `&continuation-token=${encodeURIComponent(after)}`}`);
    for (const [, key, bytes] of page.matchAll(/<Contents>.*?<Key>(.*?)<\/Key>.*?<Size>(\d+)<\/Size>.*?<\/Contents>/gs)) {
      const kind = /\/(full|small)$/.exec(key)?.[1] as "full" | "small" | undefined;
      total[kind ?? "other"].count += 1;
      total[kind ?? "other"].bytes += Number(bytes);
    }
    after = /<NextContinuationToken>(.*?)</.exec(page)?.[1] ?? "";
  } while (after);

  const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB (${bytes} bytes)`;
  for (const [kind, { count, bytes }] of Object.entries(total)) console.log(`${kind}: ${count} files, ${megabytes(bytes)}`);
  const bytes = total.full.bytes + total.small.bytes + total.other.bytes;
  console.log(`all: ${megabytes(bytes)}, ${((bytes / PLAN_BYTES) * 100).toFixed(1)}% of the Free plan's 5 GB`);
  if (bytes > TELL_ALEX_BYTES) console.log("Past 3 GB: tell Alex.");
}

async function allowOnlySite(bucket: Bucket) {
  const rule = [
    `<AllowedOrigin>${SITE}</AllowedOrigin>`,
    "<AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod>",
    "<AllowedHeader>content-type</AllowedHeader><AllowedHeader>if-none-match</AllowedHeader>",
    "<MaxAgeSeconds>3000</MaxAgeSeconds>",
  ].join("");
  const body = `<CORSConfiguration><CORSRule>${rule}</CORSRule></CORSConfiguration>`;
  await ask(bucket, "cors", { method: "PUT", body });
  // Ask as a browser would, for the site and for some other one.
  for (const origin of [SITE, "https://example.com"]) {
    const { status } = await fetch(`${bucket.address}/check`, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "content-type,if-none-match",
      },
    });
    console.log(`${origin}: ${status === 200 ? "allowed" : `refused (${status})`}`);
  }
}

try {
  await main();
} catch (error) {
  console.error(`Failed: ${error instanceof Error ? error.message : "unknown reason"}`);
  process.exit(1);
}
