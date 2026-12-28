import { handleAddPhoto, handleDeletePhoto, handleMovePhoto } from "@/server/photos/handler";

type Context = { params: Promise<{ id: string }> };

// The contract is in ../../API.md.
export const PUT = async (request: Request, { params }: Context) => handleAddPhoto(request, (await params).id);
export const PATCH = async (request: Request, { params }: Context) => handleMovePhoto(request, (await params).id);
export const DELETE = async (request: Request, { params }: Context) => handleDeletePhoto(request, (await params).id);
