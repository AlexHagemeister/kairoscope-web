import { handleDailyErase } from "@/server/photos/handler";

// Erases what is left of deleted photos and unfinished uploads. vercel.json says when.
export const maxDuration = 60;
export const GET = (request: Request) => handleDailyErase(request);
