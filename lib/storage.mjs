import { createConnection } from "node:net";
import JSZip from "jszip";
import { check } from "./domain.mjs";
const mime = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export async function fileType(name, b) {
  const ext = name.split(".").pop().toLowerCase();
  let valid = false;
  if (ext === "pdf") valid = b.subarray(0, 5).toString() === "%PDF-";
  if (ext === "png")
    valid = b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  if (["jpg", "jpeg"].includes(ext))
    valid = b.subarray(0, 3).toString("hex") === "ffd8ff";
  if (
    ["docx", "xlsx"].includes(ext) &&
    b.subarray(0, 4).toString("hex") === "504b0304"
  ) {
    try {
      const zip = await JSZip.loadAsync(b);
      valid =
        !!zip.file("[Content_Types].xml") &&
        !!zip.file(ext === "xlsx" ? "xl/workbook.xml" : "word/document.xml") &&
        !Object.keys(zip.files).some((k) => k.endsWith("vbaProject.bin"));
    } catch {
      valid = false;
    }
  }
  check(valid, "Choose a valid PDF, PNG, JPG, DOCX or XLSX file.");
  return mime[ext];
}
export async function scan(bytes) {
  const host = process.env.CLAMD_HOST;
  if (!host) {
    check(
      process.env.APP_ENV !== "production",
      "File scanner is unavailable.",
      503,
    );
    return;
  }
  const response = await new Promise((resolve, reject) => {
    const socket = createConnection({
      host,
      port: Number(process.env.CLAMD_PORT || 3310),
    });
    let result = "";
    socket.setTimeout(15000, () =>
      socket.destroy(new Error("Scanner timeout")),
    );
    socket.on("error", reject);
    socket.on("data", (b) => {
      result += b.toString();
      if (result.includes("\0")) {
        resolve(result);
        socket.destroy();
      }
    });
    socket.on("end", () => resolve(result));
    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      for (let i = 0; i < bytes.length; i += 65536) {
        const chunk = bytes.subarray(i, i + 65536),
          size = Buffer.alloc(4);
        size.writeUInt32BE(chunk.length);
        socket.write(size);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
  });
  check(
    response.trim().replace(/\0/g, "") === "stream: OK",
    "File scanner did not clear this file.",
  );
}
