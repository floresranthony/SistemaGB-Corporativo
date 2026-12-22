import { describe, expect, it } from "vitest";
import {
  DEFAULT_OPCIONES_PLAME,
  generarArchivosPlamePorEmpresa,
  generarZipPlame,
} from "./plameExporter";
import type { SnapshotBoletaR08 } from "./types";

function crearSnapshotPrueba(
  overrides?: Partial<SnapshotBoletaR08>
): SnapshotBoletaR08 {
  return {
    template_version: "R08-v1",
    version: 1,
    emitido_en_iso: "2026-12-21T12:00:00.000Z",
    fecha_generacion_str: "21/12/2026",
    hora_generacion_str: "12:00:00",
    periodo_anio: 2026,
    periodo_mes: 12,
    periodo_str: "12/2026",
    numero_orden: "",
    empresa: {
      id: 1,
      ruc: "20545781485",
      razon_social: "GRUPO BAX S.A.C.",
    },
    firma: {
      vigencia_id: null,
      storage_path: null,
      firmante_nombre: "CLARICIA SALAZAR",
      firmante_cargo: "GERENTE",
    },
    trabajador: {
      persona_id: 1,
      vinculo_laboral_id: 1,
      tipo_documento: "DNI",
      codigo_documento_sunat: "01",
      numero_documento: "02888876",
      nombre_completo: "JUAN PEREZ",
      situacion: "ACTIVO O SUBSIDIADO",
      fecha_ingreso_str: "01/01/2026",
      tipo_trabajador: "OBRERO",
      regimen_pensionario: "SPP - INTEGRA",
      cuspp: "123456ABCDE0",
      condicion_domicilio: "Domiciliado",
      otros_empleadores_quinta: "No tiene",
    },
    asistencia: {
      dias_laborados: 29,
      dias_no_laborados: 2,
      dias_subsidiados: 0,
      jornada_horas: 192,
      jornada_minutos: 30,
      suspensiones: [
        { tipo: "07", motivo: "S.P. FALTA NO JUSTIFICADA", dias: 1 },
        { tipo: "20", motivo: "S.I. ENFERMEDAD O ACCIDENTE", dias: 1 },
      ],
    },
    lineas: [
      { codigo: "0121", concepto: "BÁSICO", seccion: "INGRESO", importe: 1230, afecto_essalud: true, detalle_origen: [] },
      { codigo: "0909", concepto: "MOVILIDAD", seccion: "INGRESO", importe: 150, afecto_essalud: false, detalle_origen: [] },
      { codigo: "1002", concepto: "BONO EXT", seccion: "INGRESO", importe: 80, afecto_essalud: false, detalle_origen: [] },
      { codigo: "0701", concepto: "ADELANTO", seccion: "DESCUENTO", importe: 300, afecto_essalud: false, detalle_origen: [] },
      { codigo: "0601", concepto: "COMISION AFP", seccion: "APORTE_TRABAJADOR", importe: 0, afecto_essalud: false, detalle_origen: [] },
      { codigo: "0605", concepto: "QUINTA", seccion: "APORTE_TRABAJADOR", importe: 0, afecto_essalud: false, detalle_origen: [] },
      { codigo: "0606", concepto: "PRIMA AFP", seccion: "APORTE_TRABAJADOR", importe: 16.85, afecto_essalud: false, detalle_origen: [] },
      { codigo: "0608", concepto: "APORTE AFP", seccion: "APORTE_TRABAJADOR", importe: 123, afecto_essalud: false, detalle_origen: [] },
      { codigo: "0803", concepto: "VIDA LEY", seccion: "APORTE_EMPLEADOR", importe: 3.75, afecto_essalud: false, detalle_origen: [] },
      { codigo: "0804", concepto: "ESSALUD", seccion: "APORTE_EMPLEADOR", importe: 110.7, afecto_essalud: false, detalle_origen: [] },
      { codigo: "0805", concepto: "SCTR PENSION", seccion: "APORTE_EMPLEADOR", importe: 6.18, afecto_essalud: false, detalle_origen: [] },
      { codigo: "0810", concepto: "SCTR SALUD", seccion: "APORTE_EMPLEADOR", importe: 7.34, afecto_essalud: false, detalle_origen: [] },
    ],
    totales: {
      total_ingresos: 1460,
      total_descuentos: 300,
      total_aportes_trabajador: 139.85,
      neto_boleta: 1020.15,
      neto_excel: 1020.15,
      diferencia_neto: 0,
      base_afecta_essalud: 1230,
      total_aportes_empleador: 127.97,
    },
    parametros_usados: {
      rmv: 1230,
      tasa_essalud: 0.09,
      seguros: { vida_ley_0803: 3.75, sctr_pension_0805: 6.18, sctr_salud_0810: 7.34 },
    },
    nombre_archivo_plame: "20545781485_202612_01_02888876_r08.pdf",
    ...overrides,
  };
}

describe("Exportador TXT PDT PLAME (.jor, .snl, .rem)", () => {
  it("Genera nombres oficiales Anexo 3, conserva ceros iniciales y excluye autocalculados por defecto", () => {
    const snap = crearSnapshotPrueba();
    const res = generarArchivosPlamePorEmpresa([snap], DEFAULT_OPCIONES_PLAME);
    expect(res).toHaveLength(1);

    const emp = res[0];
    expect(emp.jor.nombre).toBe("060120261220545781485.jor");
    expect(emp.snl.nombre).toBe("060120261220545781485.snl");
    expect(emp.rem.nombre).toBe("060120261220545781485.rem");

    // .jor: TipoDoc|NumDoc|HorasOrd|MinOrd|HorasSob|MinSob|
    expect(emp.jor.contenido).toBe("01|02888876|192|30|||");

    // .snl: TipoDoc|NumDoc|TipoSusp|Dias|
    expect(emp.snl.contenido).toBe("01|02888876|07|1|\r\n01|02888876|20|1|");

    // .rem: incluye ingresos + 1002 + 0701; excluye 0601/0606/0608/0804/0605(0)/0803/0805/0810
    const remLineas = emp.rem.contenido.split("\r\n");
    expect(remLineas).toEqual([
      "01|02888876|0121|1230.00|1230.00|",
      "01|02888876|0701|300.00|300.00|",
      "01|02888876|0909|150.00|150.00|",
      "01|02888876|1002|80.00|80.00|",
    ]);
    expect(emp.codigosPropios10xx).toEqual(["1002"]);
    expect(emp.totalesControl.ingresosAfectos).toBe(1230);
    expect(emp.totalesControl.ingresosNoAfectos).toBe(230);
    expect(emp.totalesControl.descuentos).toBe(300);
  });

  it("Respeta switches opcionales (0803/0805/0810, 0605 en cero, sobretiempo 0|0|) e incluye liquidaciones 0114/0313/0407/0904", () => {
    const snapBaja = crearSnapshotPrueba({
      trabajador: {
        ...crearSnapshotPrueba().trabajador,
        codigo_documento_sunat: "04",
        numero_documento: "004470061",
        situacion: "BAJA",
      },
      lineas: [
        ...crearSnapshotPrueba().lineas,
        { codigo: "0114", concepto: "VACACIONES TRUNCAS", seccion: "INGRESO", importe: 337.55, afecto_essalud: true, detalle_origen: [] },
        { codigo: "0313", concepto: "BONIF EXT", seccion: "INGRESO", importe: 42.39, afecto_essalud: false, detalle_origen: [] },
        { codigo: "0407", concepto: "GRATI PROP", seccion: "INGRESO", importe: 471.0, afecto_essalud: false, detalle_origen: [] },
        { codigo: "0904", concepto: "CTS", seccion: "INGRESO", importe: 337.55, afecto_essalud: false, detalle_origen: [] },
      ],
    });

    const res = generarArchivosPlamePorEmpresa([snapBaja], {
      sobretiempoComoCero: true,
      incluir0605EnCero: true,
      incluir0803VidaLey: true,
      incluir0805SctrPension: true,
      incluir0810SctrSalud: true,
      incluirCeroHorasEnJor: true,
    });

    const emp = res[0];
    expect(emp.jor.contenido).toBe("04|004470061|192|30|0|0|");
    expect(emp.rem.contenido).toContain("04|004470061|0114|337.55|337.55|");
    expect(emp.rem.contenido).toContain("04|004470061|0313|42.39|42.39|");
    expect(emp.rem.contenido).toContain("04|004470061|0407|471.00|471.00|");
    expect(emp.rem.contenido).toContain("04|004470061|0904|337.55|337.55|");
    expect(emp.rem.contenido).toContain("04|004470061|0605|0.00|0.00|");
    expect(emp.rem.contenido).toContain("04|004470061|0803|3.75|3.75|");
    expect(emp.rem.contenido).toContain("04|004470061|0805|6.18|6.18|");
    expect(emp.rem.contenido).toContain("04|004470061|0810|7.34|7.34|");
    // 0804 y AFP siguen excluidos siempre
    expect(emp.rem.contenido).not.toContain("|0804|");
    expect(emp.rem.contenido).not.toContain("|0608|");
  });

  it("Empaqueta correctamente un ZIP organizado por empresa", async () => {
    const snap = crearSnapshotPrueba();
    const res = generarArchivosPlamePorEmpresa([snap]);
    const zipBlob = await generarZipPlame(res);
    expect(zipBlob.size).toBeGreaterThan(100);
  });
});
