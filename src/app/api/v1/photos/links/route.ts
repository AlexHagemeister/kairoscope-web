import { handlePhotoLinks } from "@/server/photos/handler";

// The contract is in ../../API.md.
export const POST = (request: Request) => handlePhotoLinks(request);
