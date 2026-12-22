const UNIDADES = [
  "",
  "UN",
  "DOS",
  "TRES",
  "CUATRO",
  "CINCO",
  "SEIS",
  "SIETE",
  "OCHO",
  "NUEVE",
];

const ESPECIALES_10_29: Record<number, string> = {
  10: "DIEZ",
  11: "ONCE",
  12: "DOCE",
  13: "TRECE",
  14: "CATORCE",
  15: "QUINCE",
  16: "DIECISEIS",
  17: "DIECISIETE",
  18: "DIECIOCHO",
  19: "DIECINUEVE",
  20: "VEINTE",
  21: "VEINTIUN",
  22: "VEINTIDOS",
  23: "VEINTITRES",
  24: "VEINTICUATRO",
  25: "VEINTICINCO",
  26: "VEINTISEIS",
  27: "VEINTISIETE",
  28: "VEINTIOCHO",
  29: "VEINTINUEVE",
};

const DECENAS = [
  "",
  "DIEZ",
  "VEINTE",
  "TREINTA",
  "CUARENTA",
  "CINCUENTA",
  "SESENTA",
  "SETENTA",
  "OCHENTA",
  "NOVENTA",
];

const CENTENAS = [
  "",
  "CIENTO",
  "DOSCIENTOS",
  "TRESCIENTOS",
  "CUATROCIENTOS",
  "QUINIENTOS",
  "SEISCIENTOS",
  "SETECIENTOS",
  "OCHOCIENTOS",
  "NOVECIENTOS",
];

function convertirMenorMil(n: number): string {
  if (n === 0) return "";
  if (n === 100) return "CIEN";

  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes: string[] = [];

  if (c > 0) partes.push(CENTENAS[c]);

  if (resto > 0) {
    if (resto < 10) {
      partes.push(UNIDADES[resto]);
    } else if (resto <= 29) {
      partes.push(ESPECIALES_10_29[resto]);
    } else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      if (u === 0) {
        partes.push(DECENAS[d]);
      } else {
        partes.push(`${DECENAS[d]} Y ${UNIDADES[u]}`);
      }
    }
  }

  return partes.join(" ");
}

function convertirEntero(n: number): string {
  if (n === 0) return "CERO";

  const millones = Math.floor(n / 1_000_000);
  const restoMillon = n % 1_000_000;
  const miles = Math.floor(restoMillon / 1000);
  const unidades = restoMillon % 1000;

  const partes: string[] = [];

  if (millones > 0) {
    partes.push(
      millones === 1 ? "UN MILLON" : `${convertirMenorMil(millones)} MILLONES`
    );
  }

  if (miles > 0) {
    partes.push(miles === 1 ? "MIL" : `${convertirMenorMil(miles)} MIL`);
  }

  if (unidades > 0) {
    partes.push(convertirMenorMil(unidades));
  }

  return partes.join(" ").replace(/\s+/g, " ").trim();
}

export function montoALetrasSoles(monto: number): string {
  const safe = Number.isFinite(monto) ? Math.max(0, monto) : 0;
  const centimosTotal = Math.round(safe * 100);
  const entero = Math.floor(centimosTotal / 100);
  const centimos = String(centimosTotal % 100).padStart(2, "0");

  let texto = convertirEntero(entero);
  // Si termina en "UN" (ej. 1 -> UNO, 21 -> VEINTIUNO) en contexto "CON XX/100 SOLES", en español financiero peruano "UN CON" -> "UNO CON" o "UN SOL"
  if (texto === "UN") texto = "UNO";

  return `${texto} CON ${centimos}/100 SOLES`;
}
