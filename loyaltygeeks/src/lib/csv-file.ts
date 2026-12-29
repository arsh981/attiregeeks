/** The text of a CSV the owner picked. Explains what to do when it's an Excel file instead. */
export async function readCsvText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 2));
  if ((head[0] === 0x50 && head[1] === 0x4b) || (head[0] === 0xd0 && head[1] === 0xcf)) {
    throw new Error("That's an Excel file. Open it, choose File, then Save as, pick CSV, and upload the CSV here.");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf); // CSVs saved by older Excel
  }
}
