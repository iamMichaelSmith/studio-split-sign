const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");

const DEFAULT_LOGO_PATH = path.join(__dirname, "..", "public", "pdf-logo-mark.png");

let cachedPdfBuffer = null;

function drawField(pdf, label, x, y, width, height = 28) {
  pdf.save();
  pdf.roundedRect(x, y, width, height, 4).strokeColor("#c8b68b").lineWidth(0.8).stroke();
  pdf.fillColor("#7a6740").fontSize(7).text(label.toUpperCase(), x + 8, y + 5, { width: width - 16 });
  pdf.restore();
}

function drawHeader(pdf, logoPath) {
  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const top = pdf.y;
  const textLeft = left + 82;

  pdf.save();
  pdf.roundedRect(left, top, width, 62, 10).fill("#111111");
  if (logoPath && fs.existsSync(logoPath)) {
    pdf.image(logoPath, left + 14, top + 8, { fit: [54, 54], align: "center", valign: "center" });
  } else {
    pdf.roundedRect(left + 14, top + 11, 54, 38, 8).fill("#d4af37");
  }
  pdf.fillColor("#d4af37").fontSize(9).text("SPLIT SHEET STUDIO", textLeft, top + 12, {
    width: width - (textLeft - left) - 18,
    characterSpacing: 1.2
  });
  pdf.fillColor("#ffffff").fontSize(15.5).text("Free Music Split Sheet Template", textLeft, top + 24, {
    width: width - (textLeft - left) - 18
  });
  pdf.fillColor("#d8d8d8").fontSize(8).text("Printable blank form | Blak Marigold Studio", textLeft, top + 42, {
    width: width - (textLeft - left) - 18
  });
  pdf.restore();
  pdf.moveDown(3.6);
}

function drawSectionTitle(pdf, title) {
  pdf.moveDown(0.4);
  pdf.fillColor("#b8860b").fontSize(11).text(title.toUpperCase(), { characterSpacing: 0.6 });
  pdf.moveDown(0.35);
}

function drawContributorBlock(pdf, index, left, width) {
  const top = pdf.y;
  const height = 168;
  pdf.save();
  pdf.roundedRect(left, top, width, height, 8).fillAndStroke("#ffffff", "#c8b68b");
  pdf.roundedRect(left + 12, top + 10, 92, 16, 8).fill("#f3ead4");
  pdf.fillColor("#6b5b3a").fontSize(7).text(`CONTRIBUTOR ${index}`, left + 12, top + 14, {
    width: 92,
    align: "center"
  });

  const colGap = 12;
  const colWidth = (width - 36 - colGap) / 2;
  const col1 = left + 12;
  const col2 = col1 + colWidth + colGap;
  let y = top + 36;

  drawField(pdf, "Legal name", col1, y, colWidth);
  drawField(pdf, "Role (writer / producer / artist)", col2, y, colWidth);
  y += 34;
  drawField(pdf, "Email", col1, y, colWidth);
  drawField(pdf, "Phone", col2, y, colWidth);
  y += 34;
  drawField(pdf, "PRO (ASCAP / BMI / SESAC / GMR / other)", col1, y, colWidth);
  drawField(pdf, "IPI / CAE", col2, y, colWidth);
  y += 34;
  drawField(pdf, "Publisher name", col1, y, colWidth);
  drawField(pdf, "Publisher IPI / CAE", col2, y, colWidth);
  pdf.restore();
  pdf.y = top + height + 10;
}

function drawSignatureBlock(pdf, index, left, width) {
  const top = pdf.y;
  const height = 78;
  pdf.save();
  pdf.roundedRect(left, top, width, height, 8).fillAndStroke("#fbf7ee", "#d9ccb1");
  pdf.fillColor("#6b5b3a").fontSize(8).text(`SIGNATURE ${index}`, left + 12, top + 10, { width: 120 });
  pdf.moveTo(left + 12, top + 48).lineTo(left + width - 160, top + 48).strokeColor("#6f6f6f").lineWidth(0.8).stroke();
  pdf.fillColor("#666666").fontSize(7).text("Signature", left + 12, top + 52, { width: 120 });
  drawField(pdf, "Date", left + width - 140, top + 28, 128, 34);
  pdf.restore();
  pdf.y = top + height + 10;
}

function buildFreeSplitSheetTemplatePdf({ logoPath = DEFAULT_LOGO_PATH } = {}) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: "LETTER",
      margins: { top: 36, bottom: 42, left: 36, right: 36 },
      info: {
        Title: "Free Music Split Sheet Template | Split Sheet Studio",
        Author: "Split Sheet Studio / Blak Marigold Studio",
        Subject: "Blank printable music split sheet template",
        Keywords: "split sheet template, music split sheet, songwriter split sheet, producer split sheet"
      }
    });
    const chunks = [];
    pdf.on("data", (chunk) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);

    const left = pdf.page.margins.left;
    const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;

    drawHeader(pdf, logoPath);

    pdf.fillColor("#333333").fontSize(9).text(
      "Use this blank form to record song ownership before everyone leaves the session. Writer, publisher, and master columns that you use must each total 100%. This template is paperwork guidance, not legal advice.",
      left,
      pdf.y,
      { width, lineGap: 2 }
    );
    pdf.moveDown(0.8);

    drawSectionTitle(pdf, "Song information");
    drawField(pdf, "Song title", left, pdf.y, width * 0.62);
    drawField(pdf, "Alternate / working title", left + width * 0.62 + 10, pdf.y, width * 0.38 - 10);
    pdf.y += 34;
    drawField(pdf, "Session date", left, pdf.y, width * 0.32);
    drawField(pdf, "Studio / location", left + width * 0.32 + 10, pdf.y, width * 0.36 - 10);
    drawField(pdf, "Rights covered (composition / master / both)", left + width * 0.68 + 10, pdf.y, width * 0.32 - 10);
    pdf.y += 34;
    drawField(pdf, "ISWC (if assigned)", left, pdf.y, width * 0.5 - 5);
    drawField(pdf, "ISRC (if assigned)", left + width * 0.5 + 5, pdf.y, width * 0.5 - 5);
    pdf.y += 38;

    drawSectionTitle(pdf, "Ownership shares (each used column must total 100%)");
    const shareTop = pdf.y;
    const shareCols = [
      { label: "Writer share total", hint: "Composition" },
      { label: "Publisher share total", hint: "Composition" },
      { label: "Master share total", hint: "Recording" }
    ];
    const shareWidth = (width - 20) / 3;
    shareCols.forEach((col, index) => {
      const x = left + index * (shareWidth + 10);
      pdf.save();
      pdf.roundedRect(x, shareTop, shareWidth, 46, 6).fillAndStroke("#fffdf8", "#c8b68b");
      pdf.fillColor("#7a6740").fontSize(7).text(col.label.toUpperCase(), x + 10, shareTop + 8, { width: shareWidth - 20 });
      pdf.fillColor("#111111").fontSize(12).text("________ %", x + 10, shareTop + 22, { width: shareWidth - 20 });
      pdf.fillColor("#666666").fontSize(7).text(col.hint, x + 10, shareTop + 36, { width: shareWidth - 20 });
      pdf.restore();
    });
    pdf.y = shareTop + 56;

    drawSectionTitle(pdf, "Writers, producers, and other contributors");
    drawContributorBlock(pdf, 1, left, width);
    drawContributorBlock(pdf, 2, left, width);

    pdf.addPage();
    drawHeader(pdf, logoPath);
    drawSectionTitle(pdf, "Additional contributors");
    drawContributorBlock(pdf, 3, left, width);
    drawContributorBlock(pdf, 4, left, width);

    drawSectionTitle(pdf, "Per-person ownership percentages");
    const tableTop = pdf.y;
    const headers = ["Name", "Role", "Writer %", "Publisher %", "Master %"];
    const colWidths = [width * 0.28, width * 0.18, width * 0.18, width * 0.18, width * 0.18];
    let x = left;
    headers.forEach((header, index) => {
      pdf.save();
      pdf.rect(x, tableTop, colWidths[index], 22).fillAndStroke("#111111", "#111111");
      pdf.fillColor("#d4af37").fontSize(7.5).text(header.toUpperCase(), x + 6, tableTop + 7, {
        width: colWidths[index] - 12
      });
      pdf.restore();
      x += colWidths[index];
    });
    let rowY = tableTop + 22;
    for (let row = 0; row < 4; row += 1) {
      x = left;
      colWidths.forEach((colWidth) => {
        pdf.rect(x, rowY, colWidth, 26).strokeColor("#c8b68b").stroke();
        x += colWidth;
      });
      rowY += 26;
    }
    pdf.y = rowY + 14;
    pdf.fillColor("#555555").fontSize(8).text(
      "Tip: writer and publisher columns each total 100% for composition rights. Use the master column only when this sheet also divides the recording, and that column must also total 100%.",
      left,
      pdf.y,
      { width, lineGap: 2 }
    );
    pdf.moveDown(0.8);

    drawSectionTitle(pdf, "Notes");
    pdf.save();
    pdf.roundedRect(left, pdf.y, width, 70, 8).strokeColor("#c8b68b").stroke();
    pdf.restore();
    pdf.y += 80;

    drawSectionTitle(pdf, "Signatures and date");
    drawSignatureBlock(pdf, 1, left, width);
    drawSignatureBlock(pdf, 2, left, width);
    drawSignatureBlock(pdf, 3, left, width);
    drawSignatureBlock(pdf, 4, left, width);

    pdf.fillColor("#666666").fontSize(7.5).text(
      "Split Sheet Studio · splitsheetstudio.com · Free printable template. Create and e-sign split sheets in the web app or Windows VST3 plugin on paid plans.",
      left,
      pdf.page.height - 34,
      { width, align: "center" }
    );

    pdf.end();
  });
}

async function getFreeSplitSheetTemplatePdfBuffer(options = {}) {
  if (cachedPdfBuffer && !options.forceRefresh) {
    return cachedPdfBuffer;
  }
  cachedPdfBuffer = await buildFreeSplitSheetTemplatePdf(options);
  return cachedPdfBuffer;
}

function resetFreeSplitSheetTemplatePdfCache() {
  cachedPdfBuffer = null;
}

module.exports = {
  buildFreeSplitSheetTemplatePdf,
  getFreeSplitSheetTemplatePdfBuffer,
  resetFreeSplitSheetTemplatePdfCache
};
