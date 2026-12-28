// A stand-in for the photo bucket, for tests. It takes a file only as the real
// one does: once, at the size and type its link was made for.

import type { PhotoFile, PhotoFiles, UploadLink } from "./files";

export function testBucket() {
  const stored = new Map<string, number>();
  const links = new Map<string, { key: string; type: string; bytes: number }>();
  const keyOf = ({ ownerId, id, copy }: PhotoFile) => `${ownerId}/${id}/${copy}`;
  let down = false;
  const reach = () => {
    if (down) throw new Error("Photo storage answered with 503 SlowDown");
  };

  const files: PhotoFiles = {
    async uploadLink(file, type, bytes) {
      const url = `https://bucket.test/${keyOf(file)}?link=${links.size}`;
      links.set(url, { key: keyOf(file), type, bytes });
      return { copy: file.copy, url, method: "PUT", headers: { "Content-Type": type, "If-None-Match": "*" } };
    },
    async downloadLink(file) {
      return { url: `https://bucket.test/${keyOf(file)}`, until: new Date(Date.now() + 300_000) };
    },
    async size(file) {
      reach();
      return stored.get(keyOf(file)) ?? null;
    },
    async erase(file) {
      reach();
      stored.delete(keyOf(file));
    },
  };
  return {
    files,
    stored,
    /** Uploads through a link, and answers with the status the real storage gives. */
    put({ url, headers }: UploadLink, bytes: number): number {
      const link = links.get(url);
      if (!link || headers["Content-Type"] !== link.type || headers["If-None-Match"] !== "*" || bytes !== link.bytes) return 403;
      if (stored.has(link.key)) return 412;
      stored.set(link.key, bytes);
      return 200;
    },
    breakDown: (broken: boolean) => void (down = broken),
  };
}
