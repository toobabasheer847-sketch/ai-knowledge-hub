import { Router } from "express";
import {
  createUserDocument,
  deleteUserDocument,
  getUserDocument,
  listUserDocuments,
  updateUserDocument,
  uploadUserDocument,
} from "../controllers/documents.controller";
import { requireAuthentication } from "../middleware/authenticate";
import { receivePdfUpload } from "../middleware/upload-pdf";

const documentsRouter = Router();

documentsRouter.use(requireAuthentication);
documentsRouter.get("/", listUserDocuments);
documentsRouter.post("/upload", receivePdfUpload, uploadUserDocument);
documentsRouter.post("/", createUserDocument);
documentsRouter.get("/:id", getUserDocument);
documentsRouter.put("/:id", updateUserDocument);
documentsRouter.delete("/:id", deleteUserDocument);

export default documentsRouter;
