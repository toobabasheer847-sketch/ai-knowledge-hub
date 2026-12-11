import { Router } from "express";
import {
  createUserDocument,
  deleteUserDocument,
  getUserDocument,
  listUserDocuments,
  updateUserDocument,
} from "../controllers/documents.controller";
import { requireAuthentication } from "../middleware/authenticate";

const documentsRouter = Router();

documentsRouter.use(requireAuthentication);
documentsRouter.get("/", listUserDocuments);
documentsRouter.post("/", createUserDocument);
documentsRouter.get("/:id", getUserDocument);
documentsRouter.put("/:id", updateUserDocument);
documentsRouter.delete("/:id", deleteUserDocument);

export default documentsRouter;
