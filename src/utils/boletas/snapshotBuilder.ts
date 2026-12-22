import {
  construirNombreArchivoPlame,
  formatFechaDDMMYYYY,
} from "./constants";
import type {
  EmpresaMaestro,
  PeriodoSeleccionado,
  ResultadoCalculoFila,
  SegurosEmpresaPeriodo,
  SnapshotBoletaR08,
  VinculoMaestro,
} from "./types";

export interface FirmaVigenteInfo {
  id: number;
  storage_path: string;
  firmante_nombre: string;
  firmante_cargo: string | null;
}

export function construirSnapshotBoletaR08(params: {
  periodo: PeriodoSeleccionado;
  empresa: EmpresaMaestro;
  vinculo: VinculoMaestro;
  calculo: ResultadoCalculoFila;
  seguros: SegurosEmpresaPeriodo;
  rmv: number;
  tasaEssalud: number;
  firma: FirmaVigenteInfo | null;
  version: number;
  fechaEmision?: Date;
  numeroOrden?: string;
  esBaja?: boolean;
}): SnapshotBoletaR08 {
  const ahora = params.fechaEmision || new Date();
  const dd = String(ahora.getDate()).padStart(2, "0");
  const mm = String(ahora.getMonth() + 1).padStart(2, "0");
  const yyyy = ahora.getFullYear();
  const hh = String(ahora.getHours()).padStart(2, "0");
  const mi = String(ahora.getMinutes()).padStart(2, "0");
  const ss = String(ahora.getSeconds()).padStart(2, "0");

  const periodoStr = `${String(params.periodo.mes).padStart(2, "0")}/${params.periodo.anio}`;
  const p = params.vinculo.persona;

  const nombreArchivoPlame = construirNombreArchivoPlame({
    ruc: params.empresa.ruc,
    anio: params.periodo.anio,
    mes: params.periodo.mes,
    codigoDocumentoSunat: p.tipo_documento_sunat || "01",
    numeroDocumento: p.numero_documento,
    version: params.version,
    esVigente: true,
  });

  const prefijoPeriodo = `${params.periodo.anio}-${String(params.periodo.mes).padStart(2, "0")}`;
  const cesoEnPeriodo = Boolean(
    params.esBaja ||
      (params.vinculo.fecha_cese && params.vinculo.fecha_cese.startsWith(prefijoPeriodo))
  );

  const situacion = cesoEnPeriodo
    ? "BAJA"
    : params.calculo.jornada.dias_subsidiados > 0 || params.vinculo.estado === "Activo"
      ? "ACTIVO O SUBSIDIADO"
      : params.vinculo.estado.toUpperCase();

  return {
    template_version: "R08-v1",
    version: params.version,
    emitido_en_iso: ahora.toISOString(),
    fecha_generacion_str: `${dd}/${mm}/${yyyy}`,
    hora_generacion_str: `${hh}:${mi}:${ss}`,
    periodo_anio: params.periodo.anio,
    periodo_mes: params.periodo.mes,
    periodo_str: periodoStr,
    numero_orden: (params.numeroOrden || "").trim(),
    empresa: {
      id: params.empresa.id,
      ruc: params.empresa.ruc,
      razon_social: params.empresa.razon_social,
    },
    firma: {
      vigencia_id: params.firma?.id ?? null,
      storage_path: params.firma?.storage_path ?? null,
      firmante_nombre: params.firma?.firmante_nombre ?? null,
      firmante_cargo: params.firma?.firmante_cargo ?? null,
    },
    trabajador: {
      persona_id: p.id,
      vinculo_laboral_id: params.vinculo.id,
      tipo_documento: (p.tipo_documento_codigo || "DNI").toUpperCase(),
      codigo_documento_sunat: p.tipo_documento_sunat || "01",
      numero_documento: p.numero_documento.trim(),
      nombre_completo: `${p.nombres} ${p.apellidos}`.replace(/\s+/g, " ").trim().toUpperCase(),
      situacion,
      fecha_ingreso_str: formatFechaDDMMYYYY(params.vinculo.fecha_ingreso),
      tipo_trabajador: (params.vinculo.tipo_trabajador_nombre || "EMPLEADO").toUpperCase(),
      regimen_pensionario: (
        p.sistema_pension_boleta ||
        p.sistema_pension_nombre ||
        ""
      ).toUpperCase(),
      cuspp: p.sistema_pension_tipo === "AFP" ? (p.codigo_cuss_afp || "").trim() : "",
      condicion_domicilio: p.condicion_domicilio || "Domiciliado",
      otros_empleadores_quinta: p.otros_empleadores_quinta ? "Sí tiene" : "No tiene",
    },
    asistencia: {
      dias_laborados: params.calculo.jornada.dias_laborados,
      dias_no_laborados: params.calculo.jornada.dias_no_laborados,
      dias_subsidiados: params.calculo.jornada.dias_subsidiados,
      jornada_horas: params.calculo.jornada.horas_ordinarias ?? 0,
      jornada_minutos: params.calculo.jornada.minutos_ordinarios ?? 0,
      suspensiones: params.calculo.suspensiones,
    },
    lineas: params.calculo.lineas,
    totales: params.calculo.totales,
    parametros_usados: {
      rmv: params.rmv,
      tasa_essalud: params.tasaEssalud,
      seguros: {
        vida_ley_0803: params.seguros.vida_ley_0803 ?? 0,
        sctr_pension_0805: params.seguros.sctr_pension_0805 ?? 0,
        sctr_salud_0810: params.seguros.sctr_salud_0810 ?? 0,
      },
    },
    nombre_archivo_plame: nombreArchivoPlame,
  };
}
