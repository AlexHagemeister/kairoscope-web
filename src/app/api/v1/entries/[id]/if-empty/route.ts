import { handleDeleteIfEmpty } from "@/server/entries/handler";

type Context = { params: Promise<{ id: string }> };

// An address of its own, so that a server that does not know it deletes nothing. The contract is in ../../../API.md.
export const DELETE = async (request: Request, { params }: Context) => handleDeleteIfEmpty(request, (await params).id);
