import { Router } from "express";
import {
  createUserDocument,
  createProcessUserDocument,
  createUploadUserDocument,
  deleteUserDocument,
  getUserDocument,
  listUserDocuments,
  updateUserDocument,
} from "../controllers/documents.controller";
import { requireAuthentication } from "../middleware/authenticate";
import { receivePdfUpload } from "../middleware/upload-pdf";
import {
  createOpenRouterEmbeddings,
  type EmbeddingFactory,
} from "../services/document-chunks.service";

export function createDocumentsRouter(
  createEmbeddings: EmbeddingFactory = createOpenRouterEmbeddings,
) {
  const documentsRouter = Router();

  documentsRouter.use(requireAuthentication);
  documentsRouter.get("/", listUserDocuments);
  documentsRouter.post(
    "/upload",
    receivePdfUpload,
    createUploadUserDocument(createEmbeddings),
  );
  documentsRouter.post("/:id/process", createProcessUserDocument(createEmbeddings));
  documentsRouter.post("/", createUserDocument);
  documentsRouter.get("/:id", getUserDocument);
  documentsRouter.put("/:id", updateUserDocument);
  documentsRouter.delete("/:id", deleteUserDocument);

  return documentsRouter;
}

export default createDocumentsRouter();
