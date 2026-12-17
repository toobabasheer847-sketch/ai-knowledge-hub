import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";

const emailPrefix = process.env.BROWSER_E2E_EMAIL_PREFIX;
const password = "Browser-e2e-test-password-2026";

interface UploadFixture {
  name: string;
  title: string;
  mimeType: string;
  buffer: Buffer;
  expectedText: string;
}

function createPdf(content: string): Buffer {
  const escaped = content.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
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

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function createDocx(content: string): Promise<Buffer> {
  const archive = new JSZip();
  archive.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  archive.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  archive.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body><w:p><w:r><w:t>${escapeXml(content)}</w:t></w:r></w:p><w:sectPr/></w:body>
</w:document>`,
  );
  return archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

async function createXlsx(content: string): Promise<Buffer> {
  const archive = new JSZip();
  archive.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>`,
  );
  archive.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  );
  archive.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Browser Facts" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
  );
  archive.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`,
  );
  archive.file(
    "xl/sharedStrings.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">
  <si><t>City</t></si><si><t>Marker</t></si><si><t>Harbor City</t></si><si><t>${escapeXml(content)}</t></si>
</sst>`,
  );
  archive.file(
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
    <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row>
  </sheetData>
</worksheet>`,
  );
  return archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

async function registerAndSignIn(page: Page, suffix: string): Promise<void> {
  if (!emailPrefix) {
    throw new Error("BROWSER_E2E_EMAIL_PREFIX is required for browser tests.");
  }
  const email = `${emailPrefix}${suffix}@example.test`;
  await page.goto("/register");
  await page.getByLabel("Full name").fill(`Browser ${suffix}`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("p.notice[role='status']")).toContainText(
    "Your account is ready. Sign in to continue.",
  );
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function uploadDocument(page: Page, fixture: UploadFixture): Promise<void> {
  await page.goto("/documents/upload");
  await page.getByLabel("Document title").fill(fixture.title);
  await page.locator("#document-file").setInputFiles({
    name: fixture.name,
    mimeType: fixture.mimeType,
    buffer: fixture.buffer,
  });
  await page.getByRole("button", { name: "Upload and extract text" }).click();
  await expect(page).toHaveURL(/\/documents$/);
  await expect(page.locator("p.notice[role='status']")).toContainText(
    `${fixture.title}" uploaded. Processing status: Completed.`,
  );
  await expect(page.getByRole("link", { name: fixture.title, exact: true })).toBeVisible();
}

const formatFixtures: Promise<UploadFixture>[] = [
  Promise.resolve({
    name: "browser-facts.pdf",
    title: "Browser facts PDF",
    mimeType: "application/pdf",
    buffer: createPdf(
      "BROWSER_KNOWLEDGE: The project location is Harbor City. This is the deterministic browser test fact.",
    ),
    expectedText: "BROWSER_KNOWLEDGE",
  }),
  createDocx("DOCX_BROWSER_MARKER — browser upload fixture.")
    .then((buffer) => ({
      name: "browser-notes.docx",
      title: "Browser DOCX",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer,
      expectedText: "DOCX_BROWSER_MARKER",
    })),
  createXlsx("XLSX_BROWSER_MARKER")
    .then((buffer) => ({
      name: "browser-data.xlsx",
      title: "Browser XLSX",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer,
      expectedText: "XLSX_BROWSER_MARKER",
    })),
  Promise.resolve({
    name: "browser-table.csv",
    title: "Browser CSV",
    mimeType: "text/csv",
    buffer: Buffer.from("City,Marker\nHarbor City,CSV_BROWSER_MARKER\n", "utf8"),
    expectedText: "CSV_BROWSER_MARKER",
  }),
  Promise.resolve({
    name: "browser-notes.txt",
    title: "Browser TXT",
    mimeType: "text/plain",
    buffer: Buffer.from("TXT_BROWSER_MARKER — browser upload fixture.", "utf8"),
    expectedText: "TXT_BROWSER_MARKER",
  }),
];

test("browser registration, login, validation, protected routes, and logout", async ({
  page,
}) => {
  await page.goto("/documents");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByRole("link", { name: "Create an account" }).click();
  if (!emailPrefix) {
    throw new Error("BROWSER_E2E_EMAIL_PREFIX is required for browser tests.");
  }
  const email = `${emailPrefix}auth@example.test`;
  await page.getByLabel("Full name").fill("Browser Authentication User");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("status")).toContainText(
    "Your account is ready. Sign in to continue.",
  );

  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Wrong-password-2026");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Invalid email or password.",
  );

  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Welcome back, Browser Authentication User" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

test("document empty state, validation, five formats, details, ownership, and API errors", async ({
  browser,
  page,
}) => {
  test.setTimeout(90_000);
  await registerAndSignIn(page, "library-owner");
  await expect(page.getByRole("heading", { name: "Your library is ready" })).toBeVisible();

  await page.route("**/api/documents?*", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("limit") === "20") {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    await route.continue();
  });
  await page.getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Documents" }).click();
  await expect(page.getByRole("status")).toHaveText("Loading documents…");
  await expect(page.getByRole("heading", { name: "No documents yet" })).toBeVisible();

  await page.locator(".empty-state")
    .getByRole("link", { name: "Upload a document" }).click();
  await page.locator("#document-file").setInputFiles({
    name: "unsupported.exe",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("not supported"),
  });
  await expect(page.getByRole("alert")).toContainText(
    "Choose a PDF, DOCX, XLSX, CSV, or TXT file.",
  );
  await expect(page.getByRole("button", { name: "Upload and extract text" })).toBeDisabled();

  await page.locator("#document-file").setInputFiles({
    name: "oversized.txt",
    mimeType: "text/plain",
    buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 0x41),
  });
  await expect(page.getByRole("alert")).toContainText(
    "The document must be no larger than 10 MB.",
  );

  await page.getByLabel("Document title").fill("Invalid PDF content");
  await page.locator("#document-file").setInputFiles({
    name: "invalid.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("not a PDF"),
  });
  await page.getByRole("button", { name: "Upload and extract text" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "The file content does not match its .pdf extension.",
  );

  const fixtures = await Promise.all(formatFixtures);
  for (const fixture of fixtures) {
    await uploadDocument(page, fixture);
    await expect(page.getByRole("row", { name: new RegExp(fixture.title) }))
      .toContainText("Completed");

    await page.getByRole("link", { name: fixture.title, exact: true }).click();
    await expect(page.getByRole("heading", { name: fixture.title })).toBeVisible();
    await expect(page.getByText("Completed", { exact: true })).toBeVisible();
    await expect(page.locator("pre.extracted-text")).toContainText(fixture.expectedText);
    await page.getByRole("link", { name: "All documents" }).click();
  }

  await page.getByRole("link", { name: "View Browser facts PDF" }).click();
  const privateDocumentPath = new URL(page.url()).pathname;
  await page.goto("/documents");

  const otherContext = await browser.newContext();
  try {
    const otherPage = await otherContext.newPage();
    await registerAndSignIn(otherPage, "library-other");
    await otherPage.goto(privateDocumentPath);
    await expect(otherPage.getByRole("heading", { name: "Document unavailable" })).toBeVisible();
    await expect(otherPage.getByRole("alert")).toContainText("Document not found.");
  } finally {
    await otherContext.close();
  }

  await page.route("**/api/documents?*", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Browser E2E documents service unavailable." }),
    }),
  );
  await page.reload();
  await expect(page.getByRole("alert")).toContainText(
    "Browser E2E documents service unavailable.",
  );
  await page.unroute("**/api/documents?*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("link", { name: "Browser facts PDF", exact: true })).toBeVisible();
});

test("RAG chat with deterministic AI, sources, fallback, persisted history, deletion, and responsive layout", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await registerAndSignIn(page, "chat-user");
  const pdf = await formatFixtures[0];
  await uploadDocument(page, pdf);

  await page.getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "AI Chat" }).click();
  await expect(page.getByText("No conversations yet. Start one to ask about your documents.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What would you like to know?" })).toBeVisible();

  await page.route("**/api/chat", async (route) => {
    if (route.request().method() === "POST") {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    await route.continue();
  });

  const factQuestion = "What is the test project location?";
  const composer = page.getByLabel("Ask a question about your documents");
  await composer.fill(factQuestion);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Finding an answer in your documents…",
  );
  await expect(page.getByText("The project location is Harbor City.", { exact: true })).toBeVisible();
  const sources = page.getByRole("region", { name: "Source documents" });
  await expect(sources.getByRole("link", { name: /Browser facts PDF/ })).toBeVisible();

  await composer.fill("What is its purpose?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("It supports deterministic browser end-to-end testing.", { exact: true })).toBeVisible();

  const absentQuestion = "What is the annual marketing budget?";
  await composer.fill(absentQuestion);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText(
    "I could not find this information in your uploaded documents.",
    { exact: true },
  )).toBeVisible();

  await page.reload();
  const conversation = page.getByRole("button", { name: factQuestion, exact: true });
  await expect(conversation).toBeVisible();
  await conversation.click();
  await expect(page.locator("p.chat-message-content").filter({ hasText: factQuestion }))
    .toHaveText(factQuestion);
  await expect(page.getByText("The project location is Harbor City.", { exact: true })).toBeVisible();
  await expect(page.locator("article.chat-message-assistant")
    .filter({ hasText: "The project location is Harbor City." })
    .getByRole("link", { name: /Browser facts PDF/ })).toBeVisible();
  await expect(page.getByText(absentQuestion, { exact: true })).toBeVisible();

  const desktopDimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(desktopDimensions.content).toBeLessThanOrEqual(desktopDimensions.viewport);
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
  const historyToggle = page.locator(".chat-history-toggle");
  await expect(historyToggle).toBeVisible();
  await historyToggle.click();
  await expect(historyToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("complementary", {
    name: "Current browser session conversations",
  })).toBeVisible();

  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What would you like to know?" })).toBeVisible();
  await historyToggle.click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete New conversation" }).click();
  await expect(page.getByRole("button", { name: "Delete New conversation" })).toHaveCount(0);
});
