const RUC_PERU_REGEX = /^(10|15|17|20)\d{9}$/;

export function normalizeRazonSocial(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function validateProveedorInput(input: {
  ruc?: string | null;
  razon_social?: string | null;
}): string | null {
  const cleanRuc = String(input.ruc ?? "").replace(/\D/g, "").trim();
  const cleanName = normalizeRazonSocial(String(input.razon_social ?? ""));

  if (cleanRuc.length !== 11) {
    return "El RUC debe tener exactamente 11 dígitos numéricos.";
  }

  if (!RUC_PERU_REGEX.test(cleanRuc)) {
    return "El RUC no es válido. Debe tener 11 dígitos y comenzar con 10, 15, 17 o 20.";
  }

  if (!cleanName) {
    return "La Razón Social es obligatoria.";
  }

  return null;
}

export function formatProveedorDbError(err: any): string {
  const code = String(err?.code ?? "");
  const message = String(err?.message ?? "");
  const details = String(err?.details ?? "");
  const combined = `${message} ${details}`.toLowerCase();

  if (
    combined.includes("uk_proveedores_razon_social_norm") ||
    (code === "23505" && combined.includes("razon_social"))
  ) {
    return "Ya existe un proveedor registrado con esa misma Razón Social (sin distinguir mayúsculas o espacios).";
  }

  if (
    combined.includes("proveedores_ruc_key") ||
    (code === "23505" && combined.includes("ruc"))
  ) {
    return "Ya existe un proveedor registrado con ese mismo RUC.";
  }

  if (
    combined.includes("chk_proveedores_ruc_formato") ||
    (code === "23514" && combined.includes("ruc"))
  ) {
    return "El RUC no es válido. Debe tener 11 dígitos y comenzar con 10, 15, 17 o 20.";
  }

  if (code === "23503" || combined.includes("foreign key constraint")) {
    return "No se puede eliminar este proveedor porque ya está asociado a productos, tarifas, historial de precios o requerimientos. Si ya no lo usas, puedes desactivarlo.";
  }

  if (code === "23505") {
    return "Ya existe un proveedor con los mismos datos (RUC o Razón Social duplicada).";
  }

  return message || "No se pudo guardar el proveedor.";
}
