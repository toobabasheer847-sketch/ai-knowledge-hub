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

// Extraction limits are intentionally independent of the 10 MB upload cap.
// They bound in-memory parsing and generated text for hostile documents.
export const DOCUMENT_EXTRACTION_LIMITS = {
  csvMaxRows: 10_000,
  csvMaxColumns: 256,
  csvMaxCells: 100_000,
  csvMaxRecordBytes: 64 * 1024,
  csvMaxExtractedBytes: 2 * 1024 * 1024,
  excelMaxWorksheets: 64,
  excelMaxRows: 10_000,
  excelMaxColumns: 256,
  excelMaxCells: 500_000,
  excelMaxExtractedBytes: 2 * 1024 * 1024,
} as const;

export function isDocumentExtension(
  extension: string,
): extension is DocumentExtension {
  return SUPPORTED_DOCUMENT_EXTENSIONS.some(
    (supportedExtension) => supportedExtension === extension,
  );
}
