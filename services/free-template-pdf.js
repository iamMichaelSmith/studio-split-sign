const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");

const DEFAULT_LOGO_PATH = path.join(__dirname, "..", "public", "pdf-logo-mark.png");

let cachedPdfBuffer = null;

function strokeField(pdf, label, x, y, width, height = 26) {
  pdf.save();
  pdf.roundedRect(x, y, width, height, 4).strokeColor("#c8b68b").lineWidth(0.8).stroke();
  pdf.fillColor("#7a6740").fontSize(6.5).text(String(label).toUpperCase(), x + 7, y + 4, {
    width: width - 14,
    lineBreak: false
  });
  pdf.restore();
}

function drawHeader(pdf, logoPath) {
  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const top = pdf.page.margins.top;

  pdf.save();
  pdf.roundedRect(left, top, width, 58, 10).fill("#111111");
  if (logoPath && fs.existsSync(logoPath)) {
    pdf.image(logoPath, left + 12, top + 6, { fit: [46, 46], align: "center", valign: "center" });
  } else {
    pdf.roundedRect(left + 12, top + 10, 46, 36, 8).fill("#d4af37");
  }
  const textLeft = left + 72;
  pdf.fillColor("#d4af37").fontSize(8.5).text("SPLIT SHEET STUDIO", textLeft, top + 10, {
    width: width - 90,
    characterSpacing: 1.1,
    lineBreak: false
  });
  pdf.fillColor("#ffffff").fontSize(14).text("Free Music Split Sheet Template", textLeft, top + 22, {
    width: width - 90,
    lineBreak: false
  });
  pdf.fillColor("#d8d8d8").fontSize(7.5).text("Printable blank form | Blak Marigold Studio", textLeft, top + 40, {
    width: width - 90,
    lineBreak: false
  });
  pdf.restore();
  return top + 70;
}

function drawFooter(pdf) {
  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  // Stay above the bottom margin so PDFKit does not auto-create another page.
  const footerY = pdf.page.height - pdf.page.margins.bottom - 10;
  pdf.save();
  pdf.fillColor("#666666").fontSize(7).text(
    "Split Sheet Studio · splitsheetstudio.com · Free printable template. Create and e-sign in the web app or Windows VST3 plugin on paid plans.",
    left,
    footerY,
    { width, align: "center", lineBreak: false }
  );
  pdf.restore();
}

function drawSectionTitle(pdf, title, y) {
  const left = pdf.page.margins.left;
  pdf.fillColor("#b8860b").fontSize(10).text(String(title).toUpperCase(), left, y, {
    characterSpacing: 0.5,
    lineBreak: false
  });
  return y + 16;
}

function drawContributor(pdf, index, left, width, top) {
  const height = 132;
  pdf.save();
  pdf.roundedRect(left, top, width, height, 8).fillAndStroke("#ffffff", "#c8b68b");
  pdf.roundedRect(left + 10, top + 8, 88, 14, 7).fill("#f3ead4");
  pdf.fillColor("#6b5b3a").fontSize(6.5).text(`CONTRIBUTOR ${index}`, left + 10, top + 11, {
    width: 88,
    align: "center",
    lineBreak: false
  });

  const colGap = 10;
  const colWidth = (width - 32 - colGap) / 2;
  const col1 = left + 10;
  const col2 = col1 + colWidth + colGap;
  let y = top + 30;
  const rows = [
    ["Legal name", "Role (writer / producer / artist)"],
    ["Email", "Phone"],
    ["PRO (ASCAP / BMI / SESAC / GMR / other)", "IPI / CAE"],
    ["Publisher name", "Publisher IPI / CAE"]
  ];
  rows.forEach(([leftLabel, rightLabel]) => {
    strokeField(pdf, leftLabel, col1, y, colWidth);
    strokeField(pdf, rightLabel, col2, y, colWidth);
    y += 24;
  });
  pdf.restore();
  return top + height + 8;
}

function drawSignature(pdf, index, x, y, width) {
  const height = 58;
  pdf.save();
  pdf.roundedRect(x, y, width, height, 8).fillAndStroke("#fbf7ee", "#d9ccb1");
  pdf.fillColor("#6b5b3a").fontSize(7).text(`SIGNATURE ${index}`, x + 10, y + 8, {
    width: 100,
    lineBreak: false
  });
  pdf.moveTo(x + 10, y + 34).lineTo(x + width - 120, y + 34).strokeColor("#6f6f6f").lineWidth(0.8).stroke();
  pdf.fillColor("#666666").fontSize(6.5).text("Signature", x + 10, y + 38, {
    width: 100,
    lineBreak: false
  });
  strokeField(pdf, "Date", x + width - 108, y + 16, 98, 30);
  pdf.restore();
  return height;
}

function buildFreeSplitSheetTemplatePdf({ logoPath = DEFAULT_LOGO_PATH } = {}) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: "LETTER",
      margins: { top: 32, bottom: 36, left: 36, right: 36 },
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

    // Page 1: song info + first two contributors
    let y = drawHeader(pdf, logoPath);
    pdf.fillColor("#333333").fontSize(8.5).text(
      "Use this blank form to record song ownership before everyone leaves the session. Writer, publisher, and master columns that you use must each total 100%. This template is paperwork guidance, not legal advice.",
      left,
      y,
      { width, lineGap: 1.5 }
    );
    y = pdf.y + 10;

    y = drawSectionTitle(pdf, "Song information", y);
    strokeField(pdf, "Song title", left, y, width * 0.62);
    strokeField(pdf, "Alternate / working title", left + width * 0.62 + 8, y, width * 0.38 - 8);
    y += 30;
    strokeField(pdf, "Session date", left, y, width * 0.3);
    strokeField(pdf, "Studio / location", left + width * 0.3 + 8, y, width * 0.36 - 8);
    strokeField(pdf, "Rights covered (composition / master / both)", left + width * 0.66 + 8, y, width * 0.34 - 8);
    y += 30;
    strokeField(pdf, "ISWC (if assigned)", left, y, width * 0.5 - 4);
    strokeField(pdf, "ISRC (if assigned)", left + width * 0.5 + 4, y, width * 0.5 - 4);
    y += 34;

    y = drawSectionTitle(pdf, "Ownership shares (each used column must total 100%)", y);
    const shareWidth = (width - 16) / 3;
    ["Writer share total", "Publisher share total", "Master share total"].forEach((label, index) => {
      const x = left + index * (shareWidth + 8);
      pdf.save();
      pdf.roundedRect(x, y, shareWidth, 40, 6).fillAndStroke("#fffdf8", "#c8b68b");
      pdf.fillColor("#7a6740").fontSize(6.5).text(label.toUpperCase(), x + 8, y + 6, {
        width: shareWidth - 16,
        lineBreak: false
      });
      pdf.fillColor("#111111").fontSize(11).text("________ %", x + 8, y + 20, {
        width: shareWidth - 16,
        lineBreak: false
      });
      pdf.restore();
    });
    y += 50;

    y = drawSectionTitle(pdf, "Writers, producers, and other contributors", y);
    y = drawContributor(pdf, 1, left, width, y);
    y = drawContributor(pdf, 2, left, width, y);
    drawFooter(pdf);

    // Page 2: more contributors, percentage grid, notes, signatures
    pdf.addPage();
    y = drawHeader(pdf, logoPath);
    y = drawSectionTitle(pdf, "Additional contributors", y);
    y = drawContributor(pdf, 3, left, width, y);
    y = drawContributor(pdf, 4, left, width, y);

    y = drawSectionTitle(pdf, "Per-person ownership percentages", y);
    const headers = ["Name", "Role", "Writer %", "Publisher %", "Master %"];
    const colWidths = [width * 0.28, width * 0.18, width * 0.18, width * 0.18, width * 0.18];
    let x = left;
    headers.forEach((header, index) => {
      pdf.save();
      pdf.rect(x, y, colWidths[index], 18).fillAndStroke("#111111", "#111111");
      pdf.fillColor("#d4af37").fontSize(7).text(header.toUpperCase(), x + 5, y + 5, {
        width: colWidths[index] - 10,
        lineBreak: false
      });
      pdf.restore();
      x += colWidths[index];
    });
    y += 18;
    for (let row = 0; row < 4; row += 1) {
      x = left;
      colWidths.forEach((colWidth) => {
        pdf.rect(x, y, colWidth, 20).strokeColor("#c8b68b").stroke();
        x += colWidth;
      });
      y += 20;
    }
    y += 10;

    pdf.fillColor("#555555").fontSize(7.5).text(
      "Tip: writer and publisher columns each total 100% for composition rights. Use the master column only when this sheet also divides the recording, and that column must also total 100%.",
      left,
      y,
      { width, lineGap: 1.5 }
    );
    y = pdf.y + 8;

    y = drawSectionTitle(pdf, "Notes", y);
    pdf.roundedRect(left, y, width, 42, 8).strokeColor("#c8b68b").stroke();
    y += 52;

    y = drawSectionTitle(pdf, "Signatures and date", y);
    const sigWidth = (width - 10) / 2;
    drawSignature(pdf, 1, left, y, sigWidth);
    drawSignature(pdf, 2, left + sigWidth + 10, y, sigWidth);
    y += 66;
    drawSignature(pdf, 3, left, y, sigWidth);
    drawSignature(pdf, 4, left + sigWidth + 10, y, sigWidth);
    drawFooter(pdf);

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
