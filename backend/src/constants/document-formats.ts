export const SUPPORTED_DOCUMENT_EXTENSIONS = [
  ".pdf",
  ".docx",
  ".xlsx",
  ".csv",
  ".txt",
] as const;

export type DocumentExtension =
  (typeof SUPPORTED_DOCUMENT_EXTENSIONS)[number];

export const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;

export function isDocumentExtension(
  extension: string,
): extension is DocumentExtension {
  return SUPPORTED_DOCUMENT_EXTENSIONS.some(
    (supportedExtension) => supportedExtension === extension,
  );
}
