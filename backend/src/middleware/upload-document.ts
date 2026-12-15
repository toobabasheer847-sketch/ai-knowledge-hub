import multer from "multer";
import type { RequestHandler } from "express";
import path from "node:path";
import { AppError } from "../errors/app-error";
import {
  isDocumentExtension,
  MAX_DOCUMENT_SIZE,
  SUPPORTED_DOCUMENT_EXTENSIONS,
} from "../constants/document-formats";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DOCUMENT_SIZE,
    files: 1,
    fields: 1,
    parts: 2,
    fieldNameSize: 100,
    fieldSize: 1024,
  },
  fileFilter: (_request, file, callback) => {
    const extension = path.extname(
      path.win32.basename(file.originalname),
    ).toLowerCase();
    if (!isDocumentExtension(extension)) {
      callback(
        new AppError(
          400,
          `Upload a ${SUPPORTED_DOCUMENT_EXTENSIONS.join(", ")} file.`,
        ),
      );
      return;
    }

    callback(null, true);
  },
});

export const receiveDocumentUpload: RequestHandler = (
  request,
  response,
  next,
) => {
  upload.single("file")(request, response, (error: unknown) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof AppError) {
      next(error);
      return;
    }

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        next(new AppError(413, "Documents must be no larger than 10 MB."));
        return;
      }

      next(new AppError(400, "The multipart upload is invalid."));
      return;
    }

    next(new AppError(400, "The multipart upload is malformed."));
  });
};
