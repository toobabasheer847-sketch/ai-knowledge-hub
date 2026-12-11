import multer from "multer";
import type { RequestHandler } from "express";
import path from "node:path";
import { AppError } from "../errors/app-error";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
    fields: 1,
    parts: 2,
    fieldNameSize: 100,
    fieldSize: 1024,
  },
  fileFilter: (_request, file, callback) => {
    const hasPdfExtension =
      path.extname(path.win32.basename(file.originalname)).toLowerCase() ===
      ".pdf";
    if (!hasPdfExtension || file.mimetype.toLowerCase() !== "application/pdf") {
      callback(new AppError(400, "Upload a file with a .pdf extension and PDF content type."));
      return;
    }

    callback(null, true);
  },
});

export const receivePdfUpload: RequestHandler = (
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
        next(new AppError(413, "PDF files must be no larger than 10 MB."));
        return;
      }

      next(new AppError(400, "The multipart upload is invalid."));
      return;
    }

    next(new AppError(400, "The multipart upload is malformed."));
  });
};
