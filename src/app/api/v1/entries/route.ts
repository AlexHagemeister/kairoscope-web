import { handleChanges } from "@/server/entries/handler";

// The contract is in ../API.md.
export const GET = (request: Request) => handleChanges(request);
