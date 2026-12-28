import { handlePhotoChanges } from "@/server/photos/handler";

// The contract is in ../API.md.
export const GET = (request: Request) => handlePhotoChanges(request);
