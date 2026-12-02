// Embebe los WebP CC0 de docs/ceniza/assets/ en docs/ceniza/shooter3d.js como URI data: (bloque ACTIVOS, wow §8.3).
// Ningún archivo se pide en tiempo de ejecución (CA-14 del e2e). Es idempotente: comprueba el SHA-256 de cada WebP
// frente a la tabla de docs/ceniza/assets/README.md y falla si no coincide o si falta alguno.
// Uso (desde la raíz del repo): node scripts/ceniza-arte/embeber.mjs [--comprobar]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ASSETS = path.join(RAIZ, "docs", "ceniza", "assets");
const JUEGO = path.join(RAIZ, "docs", "ceniza", "shooter3d.js");
export const GRUPOS = ["comun", "S1", "S2", "S3", "COLOSO"];
export const INICIO = "  // === ACTIVOS (generado por scripts/ceniza-arte/embeber.mjs; no editar) ===";
export const FIN = "  // === fin de ACTIVOS ===";

// Clave de un archivo: su nombre sin la resolución final (Ice003_det_1024.webp → Ice003_det).
export function clave(archivo) { return archivo.replace(/\.webp$/, "").replace(/_\d+(x\d+)?$/, ""); }

// Tabla del README: { "grupo/archivo.webp": sha256 }.
export function leerTabla(readme) {
  const t = {};
  for (const l of readme.split("\n")) {
    const m = l.match(/^\| `([^`]+\.webp)` \|.*\| (\d+) \| `([0-9a-f]{64})` \|$/);
    if (m) t[m[1]] = m[3];
  }
  return t;
}

export function bloque() {
  const tabla = leerTabla(fs.readFileSync(path.join(ASSETS, "README.md"), "utf8"));
  const lineas = [INICIO, "  // URI data: de los WebP de docs/ceniza/assets/ (CC0; licencias y SHA-256 en su README). Se decodifican por",
    "  // grupo (comun y el del sector) solo con calidad alta, WebGL2 y renderer; si uno falla, su capa queda procedural.",
    "  const ACTIVOS = congelar({"];
  let n = 0;
  for (const g of GRUPOS) {
    const archivos = fs.readdirSync(path.join(ASSETS, g)).filter((f) => f.endsWith(".webp")).sort();
    lineas.push("    " + g + ": congelar({");
    for (const f of archivos) {
      const bytes = fs.readFileSync(path.join(ASSETS, g, f));
      const sha = crypto.createHash("sha256").update(bytes).digest("hex");
      if (tabla[g + "/" + f] !== sha) throw new Error("SHA-256 de " + g + "/" + f + " no coincide con el README (" + sha + ")");
      lineas.push("      " + JSON.stringify(clave(f)) + ": \"data:image/webp;base64," + bytes.toString("base64") + "\",");
      n++;
    }
    lineas.push("    }),");
  }
  if (n !== Object.keys(tabla).length) throw new Error("el README lista " + Object.keys(tabla).length + " archivos y hay " + n);
  lineas.push("  });", FIN);
  return lineas.join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texto = fs.readFileSync(JUEGO, "utf8");
  const nuevo = bloque();
  let salida;
  const i = texto.indexOf(INICIO), j = texto.indexOf(FIN);
  if (i >= 0 && j > i) salida = texto.slice(0, i) + nuevo + texto.slice(j + FIN.length);
  else {
    const k = texto.lastIndexOf("})();");
    if (k < 0) throw new Error("no encuentro el cierre del IIFE en shooter3d.js");
    salida = texto.slice(0, k) + nuevo + "\n" + texto.slice(k);
  }
  if (process.argv.includes("--comprobar")) {
    if (salida !== texto) { console.error("El bloque ACTIVOS de shooter3d.js no está al día: ejecuta node scripts/ceniza-arte/embeber.mjs"); process.exit(1); }
    console.log("ACTIVOS al día");
  } else {
    fs.writeFileSync(JUEGO, salida);
    console.log("ACTIVOS escrito: " + (Buffer.byteLength(nuevo) / 1e6).toFixed(2) + " MB");
  }
}
