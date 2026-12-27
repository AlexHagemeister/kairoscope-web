import { readPrototype } from "@/server/prototype";

// "/" is the prototype, byte for byte, until Alex says to swap the app in.
// Static, so index.html is read once at build time.
export const dynamic = "force-static";

export async function GET() {
  return new Response(new Uint8Array(await readPrototype()), {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
