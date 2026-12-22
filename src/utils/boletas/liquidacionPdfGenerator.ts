import { jsPDF } from "jspdf";
import { formatFechaDDMMYYYY } from "./constants";
import { formatearFechaLargaEs } from "./liquidacionCalculator";
import type { FirmaImagenCargada } from "./pdfGenerator";
import type { SnapshotLiquidacionPDF } from "./types";

const MARGIN_X = 20;
const CONTENT_W = 210 - MARGIN_X * 2; // 170 mm

function fmtNum(n: number): string {
  return Number(n || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtDashOrNum(n: number): string {
  if (!n || Math.abs(n) < 0.005) return "-";
  return fmtNum(n);
}

function drawDoubleUnderline(doc: jsPDF, x1: number, x2: number, y: number) {
  doc.setDrawColor(17, 24, 39);
  doc.setLineWidth(0.25);
  doc.line(x1, y, x2, y);
  doc.setLineWidth(0.45);
  doc.line(x1, y + 0.9, x2, y + 0.9);
}

export function construirNombreArchivoLiquidacion(params: {
  ruc: string;
  fechaCese: string; // YYYY-MM-DD
  documento: string;
  version?: number;
  esVigente?: boolean;
}): string {
  const ruc = String(params.ruc).replace(/\D/g, "");
  const yyyymm = (params.fechaCese || "").replace(/-/g, "").slice(0, 6) || "000000";
  const doc = String(params.documento || "").trim();
  const vSuf =
    params.esVigente === false && params.version ? `_v${params.version}` : "";
  return `LIQ_${ruc}_${yyyymm}_${doc}${vSuf}.pdf`;
}

export function generarPdfLiquidacion(
  snap: SnapshotLiquidacionPDF,
  firmaImg?: FirmaImagenCargada | null,
  logoImg?: FirmaImagenCargada | null
): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const t = snap.trabajador;
  const r = snap.resultado;
  const inp = snap.inputs;

  doc.setTextColor(17, 24, 39);
  let y = 14;

  // 1. Logo de empresa arriba a la izquierda + RUC debajo (fiel a ejemplo liquidacion..pdf)
  const logoBoxW = 32;
  const logoBoxH = 14;
  if (logoImg?.dataUrl) {
    let drawW = logoBoxW;
    let drawH = logoBoxH;
    if (logoImg.widthPx && logoImg.heightPx && logoImg.heightPx > 0) {
      const ratio = logoImg.widthPx / logoImg.heightPx;
      if (ratio > logoBoxW / logoBoxH) {
        drawW = logoBoxW;
        drawH = logoBoxW / ratio;
      } else {
        drawH = logoBoxH;
        drawW = logoBoxH * ratio;
      }
    }
    try {
      doc.addImage(logoImg.dataUrl, logoImg.format, MARGIN_X + 2, y, drawW, drawH);
    } catch {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(snap.empresa.razon_social, MARGIN_X + 2, y + 8);
    }
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(snap.empresa.razon_social, MARGIN_X + 2, y + 8);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(snap.empresa.ruc, MARGIN_X + 18, y + logoBoxH + 3.5, { align: "center" });

  // 2. Título centrado
  y = 35;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("LIQUIDACION DE BENEFICIOS SOCIALES", 105, y, { align: "center" });
  y += 6.5;

  // 3. Ficha del trabajador
  const xLbl = MARGIN_X + 12;
  const xColon = MARGIN_X + 66;
  const xVal = MARGIN_X + 74;

  const fichaRows: Array<[string, string, boolean?]> = [
    ["APELLIDOS Y NOMBRES", t.apellidos_y_nombres.toUpperCase()],
    ["DNI/CEX", t.documento],
    ["OCUPACION", (t.ocupacion || "-").toUpperCase()],
    ["FECHA DE INICIO", formatFechaDDMMYYYY(t.fecha_inicio)],
    ["FECHA DE CESE", formatFechaDDMMYYYY(t.fecha_cese)],
    ["REGIMEN", t.regimen_label.toUpperCase()],
    ["TOTAL DIAS", `${r.total_dias_comerciales} DIAS`],
    ["DIAS EFECTIVOS LABORADOS", `${r.dias_efectivos_laborados} DIAS`, true],
  ];

  for (const [lbl, val, isBold] of fichaRows) {
    doc.setFont("helvetica", isBold ? "bold" : "normal");
    doc.setFontSize(7.8);
    doc.text(lbl, xLbl, y);
    doc.text(":", xColon, y);
    doc.text(val, xVal, y);
    y += 4.0;
  }

  // Línea gruesa separadora
  y += 1.2;
  doc.setDrawColor(17, 24, 39);
  doc.setLineWidth(0.6);
  doc.line(MARGIN_X, y, MARGIN_X + CONTENT_W, y);
  y += 5.2;

  // 4. PERIODO COMPUTABLE
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.text("PERIODO COMPUTABLE", MARGIN_X, y);
  doc.setFont("helvetica", "normal");
  doc.text(String(r.tiempo_computable.anios || ""), MARGIN_X + 54, y, { align: "center" });
  doc.setFont("helvetica", "bold");
  doc.text("AÑO (S)", MARGIN_X + 66, y, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.text(String(r.tiempo_computable.meses), MARGIN_X + 92, y, { align: "center" });
  doc.setFont("helvetica", "bold");
  doc.text("MES (ES)", MARGIN_X + 114, y, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.text(String(r.tiempo_computable.dias), MARGIN_X + 135, y, { align: "center" });
  doc.setFont("helvetica", "bold");
  doc.text("DIA (S)", MARGIN_X + 154, y, { align: "center" });
  y += 3.2;

  // 5. Recuadro de Remuneración Computable
  const boxTop = y;
  const rcRows: Array<{ label: string; valor: number | null; bold?: boolean; underline?: boolean }> = [
    { label: "-  BASICO", valor: inp.sueldo_basico },
    { label: "-  HORAS EXTRAS", valor: r.promedio_he > 0 ? r.promedio_he : null },
    { label: "-  ASIGNACION FAMILIAR", valor: inp.asignacion_familiar > 0 ? inp.asignacion_familiar : null },
    { label: "-  NOCTURNIDAD", valor: r.promedio_nocturnidad > 0 ? r.promedio_nocturnidad : null },
    { label: "-  1/6 GRATIFICACION PERCIBIDA", valor: r.sexto_gratificacion > 0 ? r.sexto_gratificacion : null },
    { label: "-  REMUNERACION COMPUTABLE PARA CTS", valor: r.rem_computable_cts, bold: true, underline: true },
    { label: "-  REMUNERACION COMPUTABLE PARA VACACIONES", valor: r.rem_computable_vacaciones, bold: true, underline: true },
    { label: "-  REMUNERACION COMPUTABLE PARA GRATIFICACION", valor: r.rem_computable_gratificacion, bold: true, underline: true },
  ];

  const boxH = rcRows.length * 3.9 + 3.6;
  doc.setLineWidth(0.5);
  doc.rect(MARGIN_X, boxTop, CONTENT_W, boxH, "S");

  let yRc = boxTop + 4.3;
  const xRcAmt = MARGIN_X + 143;
  for (const row of rcRows) {
    doc.setFont("helvetica", row.bold ? "bold" : "normal");
    doc.setFontSize(7.6);
    doc.text(row.label, MARGIN_X + 10, yRc);
    if (row.valor !== null) {
      doc.text(fmtNum(row.valor), xRcAmt, yRc, { align: "right" });
    }
    if (row.underline) {
      doc.setLineWidth(0.25);
      doc.line(xRcAmt - 18, yRc + 0.9, xRcAmt + 1, yRc + 0.9);
    }
    yRc += 3.9;
  }

  y = boxTop + boxH + 6.5;

  // Coordenadas de columnas numéricas derechas (alineadas en los 3 bloques)
  const xColStart = MARGIN_X + 84;
  const xColBase = MARGIN_X + 108;
  const xColDesc = MARGIN_X + 140;
  const xColNeto = MARGIN_X + CONTENT_W; // 190 mm

  // Aviso si < 1 mes
  if (!r.aplica_beneficios) {
    doc.setFillColor(254, 243, 199);
    doc.rect(MARGIN_X, y, CONTENT_W, 8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.text(
      r.motivo_no_aplica ||
        "Tiempo efectivo menor a 1 mes: no corresponde liquidación de beneficios sociales.",
      MARGIN_X + 3,
      y + 5.0
    );
    y += 12;
  }

  // --------------------------------------------------------------------------
  // 6. 1° COMPENSACION POR TIEMPO DE SERVICIO (CTS)
  // --------------------------------------------------------------------------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.text("1º COMPENSACION POR TIEMPO DE SERVICIO (CTS)", MARGIN_X, y);
  doc.setLineWidth(0.55);
  doc.line(MARGIN_X, y + 1.0, MARGIN_X + CONTENT_W, y + 1.0);
  y += 4.8;

  doc.setFontSize(7.2);
  doc.text("BASE IMPONIBLE", xColBase - 9, y, { align: "center" });
  doc.text("INTERESES", xColDesc - 10, y, { align: "center" });
  doc.text("NETO POR CTS", xColNeto - 11, y, { align: "center" });
  doc.setLineWidth(0.3);
  doc.line(xColStart, y + 1.4, xColNeto, y + 1.4);
  y += 6.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.3);
  doc.text(
    `DESDE EL ${formatearFechaLargaEs(r.cts.periodo_desde)} HASTA EL ${formatearFechaLargaEs(r.cts.periodo_hasta)}`,
    MARGIN_X,
    y
  );
  doc.setFontSize(7.6);
  doc.text(fmtNum(r.cts.base_imponible), xColBase, y, { align: "right" });
  doc.text(r.cts.intereses > 0 ? fmtNum(r.cts.intereses) : "0", xColDesc, y, {
    align: "right",
  });
  doc.text(fmtNum(r.cts.neto), xColNeto, y, { align: "right" });
  y += 3.8;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.4);
  doc.text("CTS TRUNCA", MARGIN_X, y);
  doc.setLineWidth(0.25);
  doc.line(xColStart, y + 1.0, xColNeto, y + 1.0);
  y += 4.0;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.text(fmtNum(r.cts.base_imponible), xColBase, y, { align: "right" });
  doc.text(r.cts.intereses > 0 ? fmtNum(r.cts.intereses) : "0", xColDesc, y, {
    align: "right",
  });
  doc.setFont("helvetica", "bold");
  doc.text(fmtNum(r.cts.neto), xColNeto, y, { align: "right" });
  drawDoubleUnderline(doc, xColStart, xColNeto, y + 1.2);
  y += 7.5;

  // --------------------------------------------------------------------------
  // 7. 2° VACACIONES TRUNCAS
  // --------------------------------------------------------------------------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.text("2º VACACIONES TRUNCAS", MARGIN_X, y);
  drawDoubleUnderline(doc, MARGIN_X, MARGIN_X + 37, y + 0.9);
  y += 5.5;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.6);
  doc.text("PERIODO A LIQUIDAR:", MARGIN_X, y);
  doc.setLineWidth(0.3);
  doc.line(MARGIN_X, y + 0.9, MARGIN_X + 37, y + 0.9);

  // Encabezados columna derecha vacaciones
  doc.setLineWidth(0.35);
  doc.line(xColStart, y - 2.6, xColNeto, y - 2.6);
  doc.setFontSize(7.1);
  doc.text("BASE IMPONIBLE", xColBase - 9, y + 1.3, { align: "center" });
  doc.text("DESCUENTO DE LEY", xColDesc - 10, y - 0.1, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.9);
  const labelPen = (inp.tasa_pension_nombre || inp.codigo_tasa_pension || "-").toUpperCase();
  const pctPen = `${(inp.tasa_total * 100).toFixed(2)}%`;
  doc.text(labelPen, xColDesc - 17, y + 3.0, { align: "center" });
  doc.text(pctPen, xColDesc - 1, y + 3.0, { align: "center" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.1);
  doc.text("NETO POR", xColNeto - 11, y - 0.1, { align: "center" });
  doc.text("VACACIONES", xColNeto - 11, y + 2.8, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.3);
  doc.text(
    `DESDE EL ${formatearFechaLargaEs(r.vacaciones.periodo_desde)} HASTA EL ${formatearFechaLargaEs(r.vacaciones.periodo_hasta)}`,
    MARGIN_X,
    y + 3.8
  );
  doc.setLineWidth(0.3);
  doc.line(xColStart, y + 4.3, xColNeto, y + 4.3);
  y += 9.5;

  const vacRows: Array<[string, number, number, number, number]> = [
    ["AÑOS", r.vacaciones.anios, r.vacaciones.bruto_anios, r.vacaciones.descuento_anios, r.vacaciones.neto_anios],
    ["MESES", r.vacaciones.meses, r.vacaciones.bruto_meses, r.vacaciones.descuento_meses, r.vacaciones.neto_meses],
    ["DIAS", r.vacaciones.dias, r.vacaciones.bruto_dias, r.vacaciones.descuento_dias, r.vacaciones.neto_dias],
  ];

  doc.setFontSize(7.6);
  for (const [lbl, cant, bruto, desc, neto] of vacRows) {
    doc.setFont("helvetica", "normal");
    doc.text(lbl, MARGIN_X, y);
    if (cant > 0) doc.text(String(cant), MARGIN_X + 46, y, { align: "center" });
    doc.text(fmtNum(bruto), xColBase, y, { align: "right" });
    doc.text(fmtDashOrNum(desc), xColDesc, y, { align: "right" });
    doc.text(fmtNum(neto), xColNeto, y, { align: "right" });
    y += 4.0;
  }

  doc.setLineWidth(0.25);
  doc.line(xColStart, y - 2.6, xColNeto, y - 2.6);
  doc.setFont("helvetica", "bold");
  doc.text("TOTAL DE VACACIONES A LIQUIDAR", MARGIN_X, y + 0.5);
  doc.setFont("helvetica", "normal");
  doc.text(fmtNum(r.vacaciones.base_imponible), xColBase, y + 0.5, { align: "right" });
  doc.text(fmtDashOrNum(r.vacaciones.descuento_total), xColDesc, y + 0.5, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.text(fmtNum(r.vacaciones.neto), xColNeto, y + 0.5, { align: "right" });
  drawDoubleUnderline(doc, xColStart, xColNeto, y + 1.6);
  y += 10.5;

  // --------------------------------------------------------------------------
  // 8. 3° GRATIFICACIONES TRUNCAS
  // --------------------------------------------------------------------------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.text("3º GRATIFICACIONES TRUNCAS", MARGIN_X, y);
  doc.setLineWidth(0.55);
  doc.line(MARGIN_X, y + 1.0, MARGIN_X + 52, y + 1.0);
  y += 4.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.3);
  doc.text(
    `DESDE EL ${formatearFechaLargaEs(r.gratificacion.periodo_desde)} HASTA EL ${formatearFechaLargaEs(r.gratificacion.periodo_hasta)}`,
    MARGIN_X,
    y
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.1);
  doc.text("BASE IMPONIBLE", xColBase - 9, y + 1.0, { align: "center" });
  doc.text("DESCUENTO DE LEY", xColDesc - 10, y + 0.2, { align: "center" });
  doc.text("NETO POR", xColNeto - 11, y - 0.5, { align: "center" });
  doc.text("GRATIFICACIONES", xColNeto - 11, y + 2.5, { align: "center" });
  doc.setLineWidth(0.3);
  doc.line(xColStart, y + 3.8, xColNeto, y + 3.8);
  y += 9.0;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  // AÑOS
  doc.text("AÑOS", MARGIN_X, y);
  doc.text("-", xColBase, y, { align: "right" });
  doc.text("-", xColNeto, y, { align: "right" });
  y += 4.0;
  // MESES
  doc.text("MESES", MARGIN_X, y);
  if (r.gratificacion.meses_completos > 0) {
    doc.text(String(r.gratificacion.meses_completos), MARGIN_X + 46, y, { align: "center" });
  }
  doc.text(fmtNum(r.gratificacion.base_gratificacion), xColBase, y, { align: "right" });
  doc.text("-", xColDesc, y, { align: "right" });
  doc.text(fmtNum(r.gratificacion.base_gratificacion), xColNeto, y, { align: "right" });
  y += 4.0;
  // DIAS
  doc.text("DIAS", MARGIN_X, y);
  doc.text("0.00", xColBase, y, { align: "right" });
  doc.text("-", xColNeto, y, { align: "right" });
  y += 4.0;
  // BONIFICACION EXTRAORDINARIA 9%
  doc.text("BONIFICACION EXTRAORDINARIA", MARGIN_X, y);
  doc.text("9%", MARGIN_X + 52, y, { align: "center" });
  doc.text(fmtNum(r.gratificacion.bonificacion_extraordinaria), xColBase, y, { align: "right" });
  doc.text("-", xColDesc, y, { align: "right" });
  doc.text(fmtNum(r.gratificacion.bonificacion_extraordinaria), xColNeto, y, { align: "right" });
  y += 4.2;

  doc.setLineWidth(0.25);
  doc.line(xColStart, y - 2.6, xColNeto, y - 2.6);
  doc.setFont("helvetica", "normal");
  doc.text(fmtNum(r.gratificacion.neto), xColBase, y + 0.4, { align: "right" });
  doc.text("-", xColDesc, y + 0.4, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.text(fmtNum(r.gratificacion.neto), xColNeto, y + 0.4, { align: "right" });
  drawDoubleUnderline(doc, xColStart, xColNeto, y + 1.5);
  y += 8.0;

  // --------------------------------------------------------------------------
  // 9. 4° OTROS INGRESOS / DESCUENTOS (solo si existen ajustes manuales)
  // --------------------------------------------------------------------------
  const ajustesValidos = (inp.ajustes || []).filter((a) => Number(a.monto || 0) > 0);
  if (ajustesValidos.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.0);
    doc.text("4º OTROS INGRESOS / DESCUENTOS DE LIQUIDACION", MARGIN_X, y);
    doc.setLineWidth(0.4);
    doc.line(MARGIN_X, y + 1.0, MARGIN_X + 76, y + 1.0);
    y += 5.0;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    for (const aj of ajustesValidos) {
      doc.text(`${aj.tipo === "DESCUENTO" ? "(-) " : "(+) "}${aj.descripcion.toUpperCase()}`, MARGIN_X, y);
      const valStr = `${aj.tipo === "DESCUENTO" ? "-" : ""}${fmtNum(aj.monto)}`;
      doc.text(valStr, xColNeto, y, { align: "right" });
      y += 4.0;
    }
    y += 3.0;
  } else {
    y += 4.0;
  }

  // --------------------------------------------------------------------------
  // 10. TOTAL A PAGAR
  // --------------------------------------------------------------------------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("TOTAL A PAGAR", MARGIN_X, y);
  doc.text(`S/.${fmtNum(r.total_a_pagar)}`, xColNeto, y, { align: "right" });
  drawDoubleUnderline(doc, xColNeto - 28, xColNeto, y + 1.3);
  y += 9.5;

  // --------------------------------------------------------------------------
  // 11. Recibo y texto de conformidad
  // --------------------------------------------------------------------------
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  const prefijoRecibi = `Recibí de ${snap.empresa.razon_social} la cantidad:`;
  doc.text(prefijoRecibi, MARGIN_X, y);

  // Banda gris con monto en letras (posición dinámica según largo de razón social)
  const anchoPrefijo = doc.getTextWidth(prefijoRecibi);
  const xBanner = Math.min(MARGIN_X + 76, MARGIN_X + anchoPrefijo + 3);
  const wBanner = MARGIN_X + CONTENT_W - xBanner;
  doc.setFillColor(218, 222, 228);
  doc.rect(xBanner, y - 3.2, wBanner, 4.4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.3);
  doc.text(r.total_en_letras, xBanner + 2, y - 0.1);

  y += 4.8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.text(
    "por concepto de pago de mis Beneficios Sociales, no teniendo nada que reclamar a la empresa",
    MARGIN_X,
    y
  );
  y += 6.0;
  doc.text("Por lo tanto firmo en señal de conformidad", MARGIN_X, y);

  // --------------------------------------------------------------------------
  // 12. Firmas (Gerente izquierda con imagen privada + Trabajador derecha)
  // --------------------------------------------------------------------------
  const yFirmaLine = Math.min(272, Math.max(y + 24, 248));

  // Firma privada del gerente sobre la línea izquierda
  if (firmaImg?.dataUrl) {
    const fMaxW = 46;
    const fMaxH = 20;
    let drawW = fMaxW;
    let drawH = fMaxH;
    if (firmaImg.widthPx && firmaImg.heightPx && firmaImg.heightPx > 0) {
      const ratio = firmaImg.widthPx / firmaImg.heightPx;
      if (ratio > fMaxW / fMaxH) {
        drawW = fMaxW;
        drawH = fMaxW / ratio;
      } else {
        drawH = fMaxH;
        drawW = fMaxH * ratio;
      }
    }
    try {
      doc.addImage(
        firmaImg.dataUrl,
        firmaImg.format,
        MARGIN_X + 12 + (46 - drawW) / 2,
        yFirmaLine - drawH + 2,
        drawW,
        drawH
      );
    } catch {
      // Fallback limpio: solo línea de firma
    }
  }

  doc.setDrawColor(17, 24, 39);
  doc.setLineWidth(0.3);
  // Línea izquierda (Gerente)
  doc.line(MARGIN_X + 8, yFirmaLine, MARGIN_X + 68, yFirmaLine);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  doc.text(
    (snap.firma.firmante_nombre || snap.empresa.razon_social).toUpperCase(),
    MARGIN_X + 38,
    yFirmaLine + 4.2,
    { align: "center" }
  );
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.text(
    (snap.firma.firmante_cargo || "GERENTE").toUpperCase(),
    MARGIN_X + 38,
    yFirmaLine + 8.0,
    { align: "center" }
  );

  // Línea derecha (Trabajador)
  doc.line(MARGIN_X + 102, yFirmaLine, MARGIN_X + CONTENT_W, yFirmaLine);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  doc.text(
    t.apellidos_y_nombres.toUpperCase(),
    MARGIN_X + 136,
    yFirmaLine + 4.2,
    { align: "center" }
  );
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.text(t.documento, MARGIN_X + 136, yFirmaLine + 8.0, { align: "center" });

  return doc;
}
