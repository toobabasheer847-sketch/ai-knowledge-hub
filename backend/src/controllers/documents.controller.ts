import type { RequestHandler } from "express";
import {
  type EmbeddingFactory,
  createOpenRouterEmbeddings,
} from "../services/document-chunks.service";
import {
  createDocument,
  deleteDocument,
  getDocument,
  listDocuments,
  processExistingDocument,
  updateDocument,
  uploadDocument,
} from "../services/documents.service";

export const listUserDocuments: RequestHandler = async (request, response) => {
  const result = await listDocuments(request.user!.id, request.query);
  response.json(result);
};

export const createUserDocument: RequestHandler = async (
  request,
  response,
) => {
  const document = await createDocument(request.user!.id, request.body);
  response.status(201).json({ document });
};

export function createUploadUserDocument(
  createEmbeddings: EmbeddingFactory = createOpenRouterEmbeddings,
): RequestHandler {
  return async (request, response) => {
    const document = await uploadDocument(
      request.user!.id,
      request.body,
      request.file,
      createEmbeddings(),
    );
    response.status(201).json({ document });
  };
}

export function createProcessUserDocument(
  createEmbeddings: EmbeddingFactory = createOpenRouterEmbeddings,
): RequestHandler {
  return async (request, response) => {
    const document = await processExistingDocument(
      request.user!.id,
      request.params.id,
      createEmbeddings(),
    );
    response.json({ document });
  };
}

export const getUserDocument: RequestHandler = async (request, response) => {
  const document = await getDocument(request.user!.id, request.params.id);
  response.json({ document });
};

export const updateUserDocument: RequestHandler = async (
  request,
  response,
) => {
  const document = await updateDocument(
    request.user!.id,
    request.params.id,
    request.body,
  );
  response.json({ document });
};

export const deleteUserDocument: RequestHandler = async (
  request,
  response,
) => {
  await deleteDocument(request.user!.id, request.params.id);
  response.status(204).end();
};
