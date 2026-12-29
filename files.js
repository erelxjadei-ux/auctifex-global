/* © 2026 AUCTIFEX. All rights reserved. */
// Turning results into PDF, Word and Excel files, then saving or sharing them
const LIBRARIES = {
  jspdf: "https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js",
  docx: "https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js",
  XLSX: "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"
};
const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  mp4: "video/mp4"
};

function loadLibrary(name) {
  if (window[name]) return Promise.resolve(window[name]);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = LIBRARIES[name];
    script.onload = () => resolve(window[name]);
    script.onerror = () => {
      script.remove();
      reject(new Error("Could not load the file tool. Check your internet."));
    };
    document.head.appendChild(script);
  });
}

function fileName(title, extension) {
  const clean = String(title).replace(/[^\p{L}\p{N} -]+/gu, " ").replace(/\s+/g, " ").trim();
  return `${clean.slice(0, 60) || "AUCTIFEX"}.${extension}`;
}

// A short line with no closing punctuation, after a gap, is a heading
function textLines(text) {
  const lines = String(text).split(/\r?\n/);
  return lines.map((line, i) => ({
    text: line,
    heading: line.trim().length > 0 && line.length < 60 && !/[.,;!?]$/.test(line.trim()) &&
      !/^\s*([-•*#@]|\d+\.)/.test(line) && (i === 0 || !lines[i - 1].trim()) &&
      Boolean(lines[i + 1]?.trim())
  }));
}

// Pages are drawn on a canvas so that ₦, emoji and accents come out right
async function makePdf(text) {
  const { jsPDF } = await loadLibrary("jspdf");
  const width = 1240, height = 1754, margin = 110, step = 40;
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ink = canvas.getContext("2d");
  let y, pages = 0;

  const newPage = () => {
    ink.fillStyle = "#fff";
    ink.fillRect(0, 0, width, height);
    ink.fillStyle = "#111";
    y = margin + step;
  };
  const addPage = () => {
    if (pages++) pdf.addPage();
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297);
  };

  newPage();
  for (const line of textLines(text)) {
    const font = `${line.heading ? "bold " : ""}26px Arial, sans-serif`;
    ink.font = font;
    const rows = [];
    let row = "";
    for (const word of line.text.split(" ")) {
      const next = row ? `${row} ${word}` : word;
      if (ink.measureText(next).width <= width - 2 * margin) {
        row = next;
        continue;
      }
      if (row) rows.push(row);
      row = "";
      // A word wider than the page (a long link) is cut into pieces
      for (const letter of word) {
        if (ink.measureText(row + letter).width > width - 2 * margin) {
          rows.push(row);
          row = "";
        }
        row += letter;
      }
    }
    rows.push(row);
    for (const part of rows) {
      if (y > height - margin) {
        addPage();
        newPage();
        ink.font = font;
      }
      ink.fillText(part, margin, y);
      y += step;
    }
  }
  addPage();
  return pdf.output("blob");
}

async function makeWord(text) {
  const docx = await loadLibrary("docx");
  const document_ = new docx.Document({
    sections: [{
      children: textLines(text).map(line => new docx.Paragraph({
        children: [new docx.TextRun({ text: line.text, bold: line.heading })]
      }))
    }]
  });
  return docx.Packer.toBlob(document_);
}

async function makeExcel(sheetName, rows) {
  const XLSX = await loadLibrary("XLSX");
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = rows[0].map(() => ({ wch: 24 }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, sheetName);
  return new Blob([XLSX.write(book, { type: "array", bookType: "xlsx" })], { type: MIME.xlsx });
}

// The first version of the Android app cannot receive files
const inOldApp = () => !window.AndroidFiles && /; wv\)/.test(navigator.userAgent);

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function download(name, blob) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// Returns a short note for the user
async function deliver(name, extension, blob, share) {
  if (window.AndroidFiles && window.AndroidFiles.beginSave) {
    // Newer app: send the file in small pieces (videos can be large)
    if (!window.AndroidFiles.beginSave(name, MIME[extension])) return "";
    const piece = 384 * 1024;
    for (let at = 0; at < blob.size; at += piece) {
      if (!window.AndroidFiles.saveChunk(await toBase64(blob.slice(at, at + piece)))) return "";
    }
    window.AndroidFiles.finishSave(share);
    return "";
  }
  if (window.AndroidFiles) {
    if (extension === "mp4") throw new Error("Please install the latest AUCTIFEX app to save videos.");
    window.AndroidFiles.saveFile(name, MIME[extension], await toBase64(blob), share);
    return "";
  }
  if (inOldApp()) throw new Error("Install the latest AUCTIFEX app to save or share files.");

  if (share) {
    const file = new File([blob], name, { type: MIME[extension] });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return "";
      } catch (error) {
        if (error.name === "AbortError") return "";
      }
    }
    download(name, blob);
    return "This browser can't share that file, so it was downloaded.";
  }

  download(name, blob);
  return "Downloaded.";
}

async function shareText(text) {
  if (window.AndroidFiles) {
    window.AndroidFiles.shareText(text);
    return "";
  }
  if (navigator.share) {
    try {
      await navigator.share({ text });
    } catch (error) {
      if (error.name !== "AbortError") throw new Error("Sharing failed. Copy the text instead.");
    }
    return "";
  }
  await navigator.clipboard.writeText(text);
  return "Copied. Paste it into any app.";
}
