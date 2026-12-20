import { normalizarTexto } from "./constants";
import type { FilaExcelCompact, PeriodoSeleccionado, VinculoMaestro } from "./types";

const PATRONES_CESE: Array<{ regex: RegExp; etiqueta: string }> = [
  { regex: /\bRENUNC[IAIO]/i, etiqueta: "RENUNCIA" },
  { regex: /\bABAND[O]?N[OA]/i, etiqueta: "ABANDONO" },
  { regex: /\bCESAD[OA]\b|\bCESE\b/i, etiqueta: "CESE" },
  { regex: /\bBAJA\b/i, etiqueta: "BAJA" },
  { regex: /\bTERMINO\s+DE\s+CONTRATO\b|\bFIN\s+DE\s+CONTRATO\b|\bNO\s+RENUEVA\b/i, etiqueta: "TÉRMINO DE CONTRATO" },
  { regex: /\bDESPID[OA]\b/i, etiqueta: "DESPIDO" },
  { regex: /\bLIQUIDACI[OÓ]N\b/i, etiqueta: "LIQUIDACIÓN" },
];

const PATRONES_TRASLADO = [
  /\bTRASLAD[OA]\b/i,
  /\bCAMBIO\s+DE\s+UNIDAD\b/i,
  /\bCAMBIO\s+DE\s+SEDE\b/i,
  /\bPASA\s+A\b/i,
  /\bROTACI[OÓ]N\b/i,
];

const PATRONES_VACACIONES_OBS = /\bVACAC/i;

export function parsearMagnitudHorasV(valor: string | number | null | undefined): {
  horas: number;
  invalido: boolean;
  textoOriginal?: string;
} {
  if (valor === null || valor === undefined || valor === "") {
    return { horas: 0, invalido: false };
  }
  if (typeof valor === "number") {
    return { horas: Math.abs(valor), invalido: !Number.isFinite(valor) };
  }
  const s = String(valor).trim();
  if (!s || s === "-") return { horas: 0, invalido: false };

  // Aceptar formatos como (-2), (-4H), -5,5, -5.5, (-1.5), 3h, (2.5 H)
  const limpio = s
    .replace(/[()]/g, "")
    .replace(/\s+/g, "")
    .replace(/HRS?|HORAS?|H$/i, "")
    .replace(/,/g, ".");

  const m = limpio.match(/^[+-]?(\d+(?:\.\d+)?)$/);
  if (!m) {
    return { horas: 0, invalido: true, textoOriginal: s };
  }
  const num = Number(m[1]);
  if (!Number.isFinite(num)) {
    return { horas: 0, invalido: true, textoOriginal: s };
  }
  return { horas: Math.abs(num), invalido: false };
}

export function detectarPosibleCese(
  fila: FilaExcelCompact,
  vinculo: VinculoMaestro | null,
  periodo: PeriodoSeleccionado
): {
  detectado: boolean;
  porVinculo: boolean;
  terminos: string[];
  soloTraslado: boolean;
} {
  const terminos: string[] = [];
  let porVinculo = false;

  // 1. Verificar fecha_cese en el vínculo dentro del periodo
  if (vinculo?.fecha_cese) {
    const prefijoPeriodo = `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}`;
    if (vinculo.fecha_cese.startsWith(prefijoPeriodo)) {
      porVinculo = true;
      terminos.push(`VÍNCULO CESE ${vinculo.fecha_cese}`);
    }
  }

  // 2. Revisar observaciones BN y motivo de descuento BI
  const textoCompleto = normalizarTexto(
    [fila.observaciones, fila.motivo_descuento].filter(Boolean).join(" | ")
  );

  if (textoCompleto) {
    for (const p of PATRONES_CESE) {
      if (p.regex.test(textoCompleto)) {
        if (!terminos.includes(p.etiqueta)) {
          terminos.push(p.etiqueta);
        }
      }
    }
  }

  const tieneTraslado =
    Boolean(textoCompleto) && PATRONES_TRASLADO.some((r) => r.test(textoCompleto));

  const detectado = porVinculo || terminos.length > 0;
  const soloTraslado = !detectado && tieneTraslado;

  return {
    detectado,
    porVinculo,
    terminos,
    soloTraslado,
  };
}

export function detectarMencionVacacionesEnObs(fila: FilaExcelCompact): boolean {
  const obs = normalizarTexto(fila.observaciones);
  if (!obs) return false;
  return PATRONES_VACACIONES_OBS.test(obs);
}

export function parsearNumeroOIncidenciaTexto(
  valor: string | number | null | undefined
): {
  esTexto: boolean;
  numero: number;
  textoOriginal?: string;
} {
  if (valor === null || valor === undefined || valor === "") {
    return { esTexto: false, numero: 0 };
  }
  if (typeof valor === "number") {
    return { esTexto: false, numero: Number.isFinite(valor) ? valor : 0 };
  }
  const s = String(valor).trim();
  if (!s || s === "-") return { esTexto: false, numero: 0 };
  const n = Number(s.replace(/,/g, "."));
  if (Number.isFinite(n) && /^[+-]?\d+(\.\d+)?$/.test(s.replace(/,/g, "."))) {
    return { esTexto: false, numero: n };
  }
  return { esTexto: true, numero: 0, textoOriginal: s };
}
