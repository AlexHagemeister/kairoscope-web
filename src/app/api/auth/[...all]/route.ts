import { handleAuthRequest } from "@/server/auth/handler";

// Signing in and out:
//   GET  /api/auth/get-session      who is signed in, or null. Renews the session.
//   POST /api/auth/sign-in/social   { provider: "google", callbackURL } -> { url } to open
//   GET  /api/auth/callback/google  where Google sends people back
//   POST /api/auth/sign-out
//   GET  /api/auth/native/start     the iPhone app's way to Google and back
//   POST /api/auth/native/token     { code, verifier } -> { token, user }
// Everything else is 404, and so is all of it on a preview. 503 means sign-in
// is not set up, and 500 that something failed, such as the database.
export const GET = (request: Request) => handleAuthRequest(request);
export const POST = (request: Request) => handleAuthRequest(request);
