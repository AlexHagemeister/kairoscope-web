import { handleDevLogin } from "@/server/auth/dev-login";

// Open /api/dev/login?as=<slug> under `bun run dev` to be signed in as your own
// test user and sent to /app. For the iPhone app add &challenge= and &state= (see
// API.md). Everywhere else it is 404.
export const GET = (request: Request) => handleDevLogin(request);
