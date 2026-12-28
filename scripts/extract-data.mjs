import fs from "node:fs";
import path from "node:path";

const sourcePath =
  process.argv[2] || "/Users/snus/Downloads/Deltarune_LineChecker.html";
const outDir = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  "../extension/data",
);

if (!fs.existsSync(sourcePath)) {
  console.error(`Source file not found: ${sourcePath}`);
  process.exit(1);
}

const html = fs.readFileSync(sourcePath, "utf8");
const start = html.indexOf("const DATA = {");
const end = html.indexOf("const FONTS = {};", start);
if (start === -1 || end === -1) {
  console.error("Could not locate const DATA = { ... } in source HTML.");
  process.exit(1);
}

const DATA = new Function(`${html.slice(start, end)}\nreturn DATA;`)();
fs.mkdirSync(outDir, { recursive: true });

for (const key of ["fonts", "en", "subs"]) {
  if (!DATA[key]) {
    console.error(`Missing DATA.${key}`);
    process.exit(1);
  }
  const dest = path.join(outDir, `${key}.json`);
  fs.writeFileSync(dest, JSON.stringify(DATA[key]));
  const kb = (fs.statSync(dest).size / 1024).toFixed(1);
  console.log(`Wrote ${dest} (${kb} KB, ${Object.keys(DATA[key]).length} keys)`);
}
