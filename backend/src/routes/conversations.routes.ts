import { Router } from "express";
import { requireAuthentication } from "../middleware/authenticate";
import {
  createConversation,
  deleteConversation,
  getConversation,
  getConversationMessages,
  listConversations,
} from "../controllers/conversations.controller";

const conversationsRouter = Router();

conversationsRouter.use(requireAuthentication);
conversationsRouter.post("/", createConversation);
conversationsRouter.get("/", listConversations);
conversationsRouter.get("/:id/messages", getConversationMessages);
conversationsRouter.get("/:id", getConversation);
conversationsRouter.delete("/:id", deleteConversation);

export default conversationsRouter;
