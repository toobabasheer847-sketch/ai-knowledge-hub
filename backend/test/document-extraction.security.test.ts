import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { DOCUMENT_EXTRACTION_LIMITS } from "../src/constants/document-formats";
import {
  DocumentContentError,
  extractDocumentText,
  validateDocumentSignature,
} from "../src/services/document-extraction.service";

function createPdf(content: string): Buffer {
  const lines = content.match(/.{1,70}/g) ?? [""];
  const textOperations = lines
    .map((line) => `(${line}) Tj 0 -14 Td`)
    .join(" ");
  const stream = `BT /F1 12 Tf 72 720 Td ${textOperations} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

async function createDocx(extraPath?: string): Promise<Buffer> {
  const archive = new JSZip();
  archive.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  archive.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Valid DOCX</w:t></w:r></w:p></w:body></w:document>`,
  );
  if (extraPath) {
    archive.file(extraPath, "unsafe");
  }
  return archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

async function createXlsx(
  options: {
    worksheets?: number;
    rows?: number;
    columns?: number;
    textLength?: number;
  } = {},
  extraPath?: string,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const worksheetCount = options.worksheets ?? 1;
  const rowCount = options.rows ?? 2;
  const columnCount = options.columns ?? 2;
  const textLength = options.textLength ?? 4;

  for (let worksheetIndex = 0; worksheetIndex < worksheetCount; worksheetIndex += 1) {
    const worksheet = workbook.addWorksheet(`Sheet ${worksheetIndex + 1}`);
    for (let rowIndex = 1; rowIndex <= rowCount; rowIndex += 1) {
      const values = Array.from(
        { length: columnCount },
        (_, columnIndex) =>
          rowIndex === 1
            ? `Header${columnIndex + 1}`
            : "x".repeat(textLength),
      );
      worksheet.addRow(values);
    }
  }
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  if (!extraPath) {
    return buffer;
  }

  const archive = await JSZip.loadAsync(buffer);
  archive.file(extraPath, "unsafe");
  return archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

test("CSV rejects row, column, and total-cell limits", async () => {
  const rowOverLimit = Buffer.from(
    `Header\n${Array.from(
      { length: DOCUMENT_EXTRACTION_LIMITS.csvMaxRows + 1 },
      () => "value",
    ).join("\n")}`,
  );
  await assert.rejects(
    extractDocumentText(".csv", rowOverLimit),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported row limit/.test(error.message),
  );

  const columnOverLimit = Buffer.from(
    `Header\n${Array.from(
      { length: DOCUMENT_EXTRACTION_LIMITS.csvMaxColumns + 1 },
      () => "value",
    ).join(",")}`,
  );
  await assert.rejects(
    extractDocumentText(".csv", columnOverLimit),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported column limit/.test(error.message),
  );

  const cellOverLimit = Buffer.from(
    Array.from(
      { length: 1001 },
      () =>
        Array.from({ length: 100 }, () => "value").join(","),
    ).join("\n"),
  );
  await assert.rejects(
    extractDocumentText(".csv", cellOverLimit),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported total-cell limit/.test(error.message),
  );
});

test("CSV rejects extracted-output limit and handles large input without spread failure", async () => {
  const outputOverLimit = Buffer.from(
    Array.from(
      { length: 100 },
      () =>
        Array.from({ length: 100 }, () => "x".repeat(300)).join(","),
    ).join("\n"),
  );
  await assert.rejects(
    extractDocumentText(".csv", outputOverLimit),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported extracted text size/.test(error.message),
  );

  const largeInput = Buffer.from(
    `Header\n${Array.from(
      { length: DOCUMENT_EXTRACTION_LIMITS.csvMaxRows + 5000 },
      () => "value",
    ).join("\n")}`,
  );
  await assert.rejects(
    extractDocumentText(".csv", largeInput),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported row limit/.test(error.message) &&
      !(error instanceof RangeError),
  );
});

test("XLSX rejects worksheet, row, column, cell, and output limits", async () => {
  await assert.rejects(
    extractDocumentText(
      ".xlsx",
      await createXlsx({
        worksheets: DOCUMENT_EXTRACTION_LIMITS.excelMaxWorksheets + 1,
      }),
    ),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported worksheet limit/.test(error.message),
  );

  await assert.rejects(
    extractDocumentText(
      ".xlsx",
      await createXlsx({
        rows: DOCUMENT_EXTRACTION_LIMITS.excelMaxRows + 1,
      }),
    ),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported row limit/.test(error.message),
  );

  await assert.rejects(
    extractDocumentText(
      ".xlsx",
      await createXlsx({
        worksheets: 2,
        rows: Math.floor(DOCUMENT_EXTRACTION_LIMITS.excelMaxRows / 2) + 1,
        columns: 1,
      }),
    ),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported row limit/.test(error.message),
  );

  await assert.rejects(
    extractDocumentText(
      ".xlsx",
      await createXlsx({
        rows: 2,
        columns: DOCUMENT_EXTRACTION_LIMITS.excelMaxColumns + 1,
      }),
    ),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported column limit/.test(error.message),
  );

  await assert.rejects(
    extractDocumentText(
      ".xlsx",
      await createXlsx({
        rows: 5001,
        columns: 100,
      }),
    ),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported (row|total-cell) limit/.test(error.message),
  );

  await assert.rejects(
    extractDocumentText(
      ".xlsx",
      await createXlsx({
        rows: 10,
        columns: 256,
        textLength: 1000,
      }),
    ),
    (error: unknown) =>
      error instanceof DocumentContentError &&
      /supported extracted text size/.test(error.message),
  );
});

test("XLSX rejects a single oversized cell before serializing it", async () => {
  const oversizedCell = "x".repeat(
    DOCUMENT_EXTRACTION_LIMITS.excelMaxExtractedBytes + 1,
  );
  const workbook = await createXlsx({
    rows: 2,
    columns: 1,
    textLength: oversizedCell.length,
  });

  const originalStringify = JSON.stringify;
  let oversizedCellSerialized = false;
  JSON.stringify = (...args) => {
    if (args[0] === oversizedCell) {
      oversizedCellSerialized = true;
    }
    return Reflect.apply(originalStringify, JSON, args);
  };
  try {
    await assert.rejects(
      extractDocumentText(".xlsx", workbook),
      (error: unknown) =>
        error instanceof DocumentContentError &&
        /supported extracted text size/.test(error.message),
    );
  } finally {
    JSON.stringify = originalStringify;
  }
  assert.equal(oversizedCellSerialized, false);
});

test("Office archive validation rejects unsafe DOCX and XLSX paths", async () => {
  const unsafePaths = [
    "../outside.txt",
    "word/../../outside.xml",
    "C:/outside.txt",
    "word\\outside.xml",
    "/outside.txt",
  ];

  for (const unsafePath of unsafePaths) {
    await assert.rejects(
      extractDocumentText(".docx", await createDocx(unsafePath)),
      (error: unknown) =>
        error instanceof DocumentContentError &&
        /not a valid DOCX document/.test(error.message),
      `DOCX accepted unsafe archive path ${unsafePath}`,
    );
    await assert.rejects(
      extractDocumentText(".xlsx", await createXlsx({}, unsafePath)),
      (error: unknown) =>
        error instanceof DocumentContentError &&
        /not a valid XLSX document/.test(error.message),
      `XLSX accepted unsafe archive path ${unsafePath}`,
    );
  }
});

test("Valid PDF, DOCX, and XLSX extraction remains functional", async () => {
  const pdfText = await extractDocumentText(
    ".pdf",
    createPdf("BT /F1 12 Tf 72 720 Td (Valid PDF) Tj ET"),
  );
  assert.match(pdfText, /Valid PDF/);

  const docxText = await extractDocumentText(
    ".docx",
    await createDocx(),
  );
  assert.match(docxText, /Valid DOCX/);

  const xlsxText = await extractDocumentText(
    ".xlsx",
    await createXlsx({
      worksheets: 2,
      rows: 3,
      columns: 2,
    }),
  );
  assert.match(xlsxText, /Sheet: Sheet 1/);
  assert.match(xlsxText, /Sheet: Sheet 2/);
  assert.match(xlsxText, /Headers: "Header1" \| "Header2"/);
  assert.match(xlsxText, /Row 2:/);

  const csvText = await extractDocumentText(
    ".csv",
    Buffer.from("Name,Value\nAlice,\n", "utf8"),
  );
  assert.match(csvText, /Headers: "Name" \| "Value"/);
  assert.match(csvText, /Row 2:.*\(empty\)/);
});

test("Document signature validation remains unchanged", () => {
  assert.doesNotThrow(() =>
    validateDocumentSignature(".pdf", Buffer.from("%PDF-1.4")),
  );
  assert.throws(
    () => validateDocumentSignature(".pdf", Buffer.from("not PDF")),
    DocumentContentError,
  );
});
