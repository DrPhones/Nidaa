import { toLatinDigits } from "./digits";

/**
 * A menu pasted from Excel or Google Sheets (cells arrive separated by tabs)
 * or read from a CSV file. Columns in this order: section, name, price, then
 * optionally English name, description, calories. A first row of titles is
 * recognised and skipped.
 */
export type MenuTableRow = { section: string; nameAr: string; price: string; nameEn: string | null; descriptionAr: string | null; calories: number | null };
export type MenuTableProblem = { row: number; message: string };
export const MAX_TABLE_ROWS = 500;

/** Splits text into cells, honouring quotes: a cell may hold commas, tabs or line breaks when quoted, as Excel writes them. */
export function splitCells(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const firstLine = source.slice(0, source.indexOf("\n") < 0 ? undefined : source.indexOf("\n"));
  const separator = firstLine.includes("\t") ? "\t" : firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === separator) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((cells) => cells.map((value) => value.replace(/\s+/g, " ").trim())).filter((cells) => cells.some((value) => value !== ""));
}

/** "١٢٫٥٠ ر.س" -> "12.50"; null when it is not one amount. */
export function readPrice(raw: string): string | null {
  const text = toLatinDigits(raw)
    .replace(/٫/g, ".")
    .replace(/٬/g, "")
    .replace(/ر\.?\s*س\.?|ريال|sar|sr|﷼|⃁/gi, "")
    .trim();
  // A comma before two digits at the end is a decimal comma; elsewhere it groups thousands.
  const plain = /^\d+,\d{1,2}$/.test(text) ? text.replace(",", ".") : text.replace(/,(?=\d{3}(\D|$))/g, "");
  return /^\d{1,8}(\.\d{1,2})?$/.test(plain) ? plain : null;
}

export function parseMenuTable(text: string): { rows: MenuTableRow[]; problems: MenuTableProblem[] } {
  const cells = splitCells(text);
  const rows: MenuTableRow[] = [];
  const problems: MenuTableProblem[] = [];
  let section = "";
  cells.forEach((line, index) => {
    const [first = "", name = "", price = "", nameEn = "", description = "", calories = ""] = line;
    const row = index + 1;
    const amount = readPrice(price);
    if (index === 0 && amount === null && !/\d/.test(toLatinDigits(price))) return; // titles
    // Excel leaves merged section cells empty after the first: they continue the section above.
    section = first || section;
    const problem = (message: string) => problems.push({ row, message });
    if (!section) return problem("اسم القسم فارغ");
    if (section.length > 80) return problem("اسم القسم أطول من 80 حرفاً");
    if (!name) return problem("اسم الصنف فارغ");
    if (name.length > 120 || nameEn.length > 120) return problem("اسم الصنف أطول من 120 حرفاً");
    if (amount === null) return problem(price ? `السعر «${price.slice(0, 20)}» غير مفهوم` : "السعر فارغ");
    if (description.length > 500) return problem("الوصف أطول من 500 حرف");
    const energy = toLatinDigits(calories).replace(/\D/g, "");
    if (energy && Number(energy) > 10000) return problem("السعرات أكبر من 10000");
    rows.push({ section, nameAr: name, price: amount, nameEn: nameEn || null, descriptionAr: description || null, calories: energy ? Number(energy) : null });
  });
  if (rows.length > MAX_TABLE_ROWS) problems.push({ row: MAX_TABLE_ROWS + 1, message: `الحد ${MAX_TABLE_ROWS} صنف في المرة الواحدة` });
  return { rows, problems };
}
