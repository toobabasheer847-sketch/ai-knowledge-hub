import type { RequestHandler } from "express";
import {
  createUserConversation,
  deleteUserConversation,
  getUserConversation,
  listUserConversationMessages,
  listUserConversations,
} from "../services/conversations.service";

export const createConversation: RequestHandler = async (request, response) => {
  const conversation = await createUserConversation(request.user!.id);
  response.status(201).json({ success: true, data: conversation });
};

export const listConversations: RequestHandler = async (request, response) => {
  const data = await listUserConversations(request.user!.id);
  response.json({ success: true, data });
};

export const getConversation: RequestHandler = async (request, response) => {
  const data = await getUserConversation(request.user!.id, request.params.id);
  response.json({ success: true, data });
};

export const getConversationMessages: RequestHandler = async (
  request,
  response,
) => {
  const data = await listUserConversationMessages(
    request.user!.id,
    request.params.id,
  );
  response.json({ success: true, data });
};

export const deleteConversation: RequestHandler = async (request, response) => {
  await deleteUserConversation(request.user!.id, request.params.id);
  response.json({ success: true, data: { deleted: true } });
};
