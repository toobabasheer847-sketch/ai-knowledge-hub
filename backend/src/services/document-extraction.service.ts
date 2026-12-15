import ExcelJS from "exceljs";
import { parse as parseCsv } from "csv-parse";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import * as unzipper from "unzipper";
import {
  DOCUMENT_EXTRACTION_LIMITS,
  type DocumentExtension,
} from "../constants/document-formats";

const PDF_SIGNATURE = Buffer.from("%PDF-");
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const MAX_ARCHIVE_ENTRIES = 2048;
const MAX_ARCHIVE_UNCOMPRESSED_SIZE = 50 * 1024 * 1024;
const MAX_CONTENT_TYPES_SIZE = 64 * 1024;

const OFFICE_PACKAGE_TYPES: Record<".docx" | ".xlsx", string> = {
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
  ".xlsx":
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
};

export class DocumentContentError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "DocumentContentError";
  }
}

export function validateDocumentSignature(
  extension: DocumentExtension,
  buffer: Buffer,
): void {
  const isPdf = buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE);
  const isZip = buffer.subarray(0, ZIP_SIGNATURE.length).equals(ZIP_SIGNATURE);

  if (
    (extension === ".pdf" && !isPdf) ||
    (extension === ".docx" && !isZip) ||
    (extension === ".xlsx" && !isZip) ||
    ((extension === ".csv" || extension === ".txt") && (isPdf || isZip))
  ) {
    throw new DocumentContentError(
      `The file content does not match its ${extension} extension.`,
    );
  }
}

function assertExtractedText(text: string, format: string): string {
  if (!text.trim()) {
    throw new DocumentContentError(
      `The ${format} file contains no extractable text.`,
    );
  }

  return text;
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer, stopAtErrors: true });

  try {
    const result = await parser.getText();
    const text = result.pages
      .map((page) => page.text.trim())
      .filter(Boolean)
      .join("\n\n");
    if (result.total < 1) {
      throw new DocumentContentError("The PDF contains no extractable text.");
    }

    return assertExtractedText(text, "PDF");
  } catch (error) {
    if (error instanceof DocumentContentError) {
      throw error;
    }

    throw new DocumentContentError("The PDF could not be read.", error);
  } finally {
    await parser.destroy();
  }
}

function hasSafeArchivePath(filePath: string): boolean {
  if (
    !filePath ||
    filePath.startsWith("/") ||
    filePath.includes("\\") ||
    filePath.includes("\0") ||
    /^[a-zA-Z]:/.test(filePath) ||
    filePath.includes(":")
  ) {
    return false;
  }

  const segments = filePath.replace(/\/$/, "").split("/");
  return segments.every(
    (segment) => segment.length > 0 && segment !== "." && segment !== "..",
  );
}

async function inspectOfficeArchive(
  extension: ".docx" | ".xlsx",
  buffer: Buffer,
): Promise<void> {
  let directory: unzipper.CentralDirectory;
  try {
    directory = await unzipper.Open.buffer(buffer);
  } catch (error) {
    throw new DocumentContentError(
      `The ${extension.slice(1).toUpperCase()} file is corrupted or unreadable.`,
      error,
    );
  }

  if (
    directory.files.length === 0 ||
    directory.files.length > MAX_ARCHIVE_ENTRIES
  ) {
    throw new DocumentContentError("The Office document has an invalid archive.");
  }

  const files = directory.files.filter((file) => file.type === "File");
  if (files.length === 0) {
    throw new DocumentContentError("The Office document archive is empty.");
  }

  const requiredParts = extension === ".docx"
    ? ["[Content_Types].xml", "word/document.xml"]
    : ["[Content_Types].xml", "xl/workbook.xml"];
  const archivePaths = new Set(directory.files.map((file) => file.path));
  if (
    directory.files.some((file) => !hasSafeArchivePath(file.path)) ||
    requiredParts.some((requiredPart) => !archivePaths.has(requiredPart))
  ) {
    throw new DocumentContentError(
      `The file is not a valid ${extension.slice(1).toUpperCase()} document.`,
    );
  }

  let totalUncompressedSize = 0;
  let contentTypes = "";
  for (const file of files) {
    if (
      !Number.isSafeInteger(file.uncompressedSize) ||
      file.uncompressedSize < 0 ||
      file.uncompressedSize > MAX_ARCHIVE_UNCOMPRESSED_SIZE
    ) {
      throw new DocumentContentError(
        "The Office document archive exceeds the supported size.",
      );
    }

    totalUncompressedSize += file.uncompressedSize;
    if (totalUncompressedSize > MAX_ARCHIVE_UNCOMPRESSED_SIZE) {
      throw new DocumentContentError(
        "The Office document archive exceeds the supported size.",
      );
    }

    const stream = file.stream();
    let actualEntrySize = 0;
    const contentTypeChunks: Buffer[] = [];
    try {
      for await (const value of stream) {
        const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
        actualEntrySize += chunk.length;
        if (
          actualEntrySize > MAX_ARCHIVE_UNCOMPRESSED_SIZE ||
          totalUncompressedSize -
            file.uncompressedSize +
            actualEntrySize > MAX_ARCHIVE_UNCOMPRESSED_SIZE
        ) {
          stream.destroy();
          throw new DocumentContentError(
            "The Office document archive exceeds the supported size.",
          );
        }

        if (file.path === "[Content_Types].xml") {
          if (actualEntrySize > MAX_CONTENT_TYPES_SIZE) {
            stream.destroy();
            throw new DocumentContentError(
              "The Office document has invalid content metadata.",
            );
          }
          contentTypeChunks.push(chunk);
        }
      }
    } catch (error) {
      if (error instanceof DocumentContentError) {
        throw error;
      }
      throw new DocumentContentError(
        "The Office document archive is corrupted or unreadable.",
        error,
      );
    }

    if (actualEntrySize !== file.uncompressedSize) {
      throw new DocumentContentError(
        "The Office document archive contains invalid file data.",
      );
    }

    if (file.path === "[Content_Types].xml") {
      contentTypes = Buffer.concat(contentTypeChunks).toString("utf8");
    }
  }

  if (!contentTypes.includes(OFFICE_PACKAGE_TYPES[extension])) {
    throw new DocumentContentError(
      `The file is not a valid ${extension.slice(1).toUpperCase()} document.`,
    );
  }
}

async function extractDocxText(buffer: Buffer): Promise<string> {
  await inspectOfficeArchive(".docx", buffer);
  try {
    const result = await mammoth.extractRawText({ buffer });
    return assertExtractedText(result.value, "DOCX");
  } catch (error) {
    if (error instanceof DocumentContentError) {
      throw error;
    }
    throw new DocumentContentError("The DOCX file could not be read.", error);
  }
}

function decodeText(buffer: Buffer, format: "CSV" | "TXT"): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch (error) {
    throw new DocumentContentError(
      `The ${format} file is not valid UTF-8 text.`,
      error,
    );
  }

  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    throw new DocumentContentError(
      `The ${format} file contains invalid text data.`,
    );
  }

  return assertExtractedText(text, format);
}

function serializeCell(value: string): string {
  return value.trim() ? JSON.stringify(value.replace(/\r\n?/g, "\n")) : "(empty)";
}

function appendExtractedText(
  parts: string[],
  text: string,
  maxBytes: number,
  format: "CSV" | "XLSX",
  state: { bytes: number },
  separator = "\n",
): void {
  const textBytes = Buffer.byteLength(text);
  const actualSeparator = parts.length > 0 ? separator : "";
  const separatorBytes = Buffer.byteLength(actualSeparator);
  if (state.bytes + separatorBytes + textBytes > maxBytes) {
    throw new DocumentContentError(
      `The ${format} file exceeds the supported extracted text size.`,
    );
  }
  parts.push(`${actualSeparator}${text}`);
  state.bytes += separatorBytes + textBytes;
}

function createCsvParser(text: string) {
  return parseCsv(text, {
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
    max_record_size: DOCUMENT_EXTRACTION_LIMITS.csvMaxRecordBytes,
  });
}

function getCsvParserError(error: unknown): DocumentContentError {
  if (error instanceof DocumentContentError) {
    return error;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "CSV_MAX_RECORD_SIZE"
  ) {
    return new DocumentContentError(
      "A CSV row exceeds the supported record size.",
      error,
    );
  }
  return new DocumentContentError("The CSV file contains invalid row data.", error);
}

async function extractCsvText(buffer: Buffer): Promise<string> {
  const text = decodeText(buffer, "CSV");
  let rowCount = 0;
  let columnCount = 0;
  let totalCells = 0;
  let hasPopulatedCells = false;
  try {
    for await (const row of createCsvParser(text)) {
      rowCount += 1;
      if (rowCount > DOCUMENT_EXTRACTION_LIMITS.csvMaxRows) {
        throw new DocumentContentError(
          "The CSV file exceeds the supported row limit.",
        );
      }
      if (row.length > DOCUMENT_EXTRACTION_LIMITS.csvMaxColumns) {
        throw new DocumentContentError(
          "The CSV file exceeds the supported column limit.",
        );
      }
      if (row.length > columnCount) {
        columnCount = row.length;
      }
      totalCells += row.length;
      if (totalCells > DOCUMENT_EXTRACTION_LIMITS.csvMaxCells) {
        throw new DocumentContentError(
          "The CSV file exceeds the supported total-cell limit.",
        );
      }
      if (row.some((cell: string) => cell.trim())) {
        hasPopulatedCells = true;
      }
    }
  } catch (error) {
    throw getCsvParserError(error);
  }

  if (rowCount === 0 || !hasPopulatedCells) {
    throw new DocumentContentError("The CSV file contains no extractable rows.");
  }

  const headers = Array.from({ length: columnCount }, () => "");
  const output: string[] = [];
  const outputState = { bytes: 0 };
  let currentRow = 0;
  try {
    for await (const row of createCsvParser(text)) {
      currentRow += 1;
      if (currentRow === 1) {
        for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
          headers[columnIndex] =
            row[columnIndex]?.trim() || `Column ${columnIndex + 1}`;
        }
        appendExtractedText(
          output,
          "CSV data",
          DOCUMENT_EXTRACTION_LIMITS.csvMaxExtractedBytes,
          "CSV",
          outputState,
        );
        appendExtractedText(
          output,
          `Headers: ${headers.map(serializeCell).join(" | ")}`,
          DOCUMENT_EXTRACTION_LIMITS.csvMaxExtractedBytes,
          "CSV",
          outputState,
        );
        continue;
      }

      const cells: string[] = [];
      for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
        cells.push(
          `${serializeCell(headers[columnIndex])}: ${serializeCell(row[columnIndex] ?? "")}`,
        );
      }
      appendExtractedText(
        output,
        `Row ${currentRow}: ${cells.join(" | ")}`,
        DOCUMENT_EXTRACTION_LIMITS.csvMaxExtractedBytes,
        "CSV",
        outputState,
      );
    }
  } catch (error) {
    throw getCsvParserError(error);
  }

  return output.join("");
}

async function extractXlsxText(buffer: Buffer): Promise<string> {
  await inspectOfficeArchive(".xlsx", buffer);

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Uint8Array.from(buffer).buffer);
  } catch (error) {
    throw new DocumentContentError("The XLSX workbook could not be read.", error);
  }

  if (workbook.worksheets.length === 0) {
    throw new DocumentContentError("The XLSX workbook contains no worksheets.");
  }
  if (
    workbook.worksheets.length >
    DOCUMENT_EXTRACTION_LIMITS.excelMaxWorksheets
  ) {
    throw new DocumentContentError(
      "The XLSX workbook exceeds the supported worksheet limit.",
    );
  }

  let hasPopulatedCells = false;
  let totalRows = 0;
  let totalCells = 0;
  const output: string[] = [];
  const outputState = { bytes: 0 };
  for (const worksheet of workbook.worksheets) {
    if (
      worksheet.columnCount >
      DOCUMENT_EXTRACTION_LIMITS.excelMaxColumns
    ) {
      throw new DocumentContentError(
        "The XLSX worksheet exceeds the supported column limit.",
      );
    }
    totalRows += worksheet.rowCount;
    if (totalRows > DOCUMENT_EXTRACTION_LIMITS.excelMaxRows) {
      throw new DocumentContentError(
        "The XLSX workbook exceeds the supported row limit.",
      );
    }
    totalCells += worksheet.rowCount * worksheet.columnCount;
    if (totalCells > DOCUMENT_EXTRACTION_LIMITS.excelMaxCells) {
      throw new DocumentContentError(
        "The XLSX workbook exceeds the supported total-cell limit.",
      );
    }

    let headers: string[] | undefined;
    worksheet.eachRow({ includeEmpty: false }, (row) => {
      const values = Array.from(
        { length: worksheet.columnCount },
        (_, index) => row.getCell(index + 1).text,
      );
      if (values.some((value) => value.trim())) {
        hasPopulatedCells = true;
        if (!headers) {
          headers = Array.from(
            { length: worksheet.columnCount },
            (_, index) => values[index]?.trim() || `Column ${index + 1}`,
          );
          appendExtractedText(
            output,
            `Sheet: ${worksheet.name}\nHeaders: ${headers.map(serializeCell).join(" | ")}`,
            DOCUMENT_EXTRACTION_LIMITS.excelMaxExtractedBytes,
            "XLSX",
            outputState,
            "\n\n",
          );
          return;
        }

        const cells: string[] = [];
        for (let index = 0; index < headers.length; index += 1) {
          cells.push(
            `${serializeCell(headers[index])}: ${serializeCell(values[index] ?? "")}`,
          );
        }
        appendExtractedText(
          output,
          `Row ${row.number}: ${cells.join(" | ")}`,
          DOCUMENT_EXTRACTION_LIMITS.excelMaxExtractedBytes,
          "XLSX",
          outputState,
        );
      }
    });

    if (!headers) {
      appendExtractedText(
        output,
        `Sheet: ${worksheet.name}\nNo populated rows.`,
        DOCUMENT_EXTRACTION_LIMITS.excelMaxExtractedBytes,
        "XLSX",
        outputState,
        "\n\n",
      );
    }
  }

  if (!hasPopulatedCells) {
    throw new DocumentContentError("The XLSX workbook contains no extractable rows.");
  }

  return assertExtractedText(output.join(""), "XLSX");
}

export async function extractDocumentText(
  extension: DocumentExtension,
  buffer: Buffer,
): Promise<string> {
  validateDocumentSignature(extension, buffer);

  switch (extension) {
    case ".pdf":
      return extractPdfText(buffer);
    case ".docx":
      return extractDocxText(buffer);
    case ".xlsx":
      return extractXlsxText(buffer);
    case ".csv":
      return extractCsvText(buffer);
    case ".txt":
      return decodeText(buffer, "TXT");
  }
}
