import { handleAddPhoto, handleChangePhoto, handleDeletePhoto } from "@/server/photos/handler";

type Context = { params: Promise<{ id: string }> };

// The contract is in ../../API.md.
export const PUT = async (request: Request, { params }: Context) => handleAddPhoto(request, (await params).id);
export const PATCH = async (request: Request, { params }: Context) => handleChangePhoto(request, (await params).id);
export const DELETE = async (request: Request, { params }: Context) => handleDeletePhoto(request, (await params).id);
