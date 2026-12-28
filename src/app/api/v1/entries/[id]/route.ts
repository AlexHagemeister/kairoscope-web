import { handleDelete, handleSave } from "@/server/entries/handler";

type Context = { params: Promise<{ id: string }> };

// The contract is in ../../API.md.
export const PUT = async (request: Request, { params }: Context) => handleSave(request, (await params).id);
export const DELETE = async (request: Request, { params }: Context) => handleDelete(request, (await params).id);
