-- ============================================================================
-- Migración: Módulo de Boletas Mensuales R08 (100% aditiva / no destructiva)
-- Fecha: 2026-12-19
-- Especificación: Reglas_Boletas_R08_V1.md + Arquitectura Zero-PDF-Storage
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Funciones auxiliares de sesión y rol (autónomas e idempotentes)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.boletas_usuario_actual_id()
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT u.id
    FROM public.usuarios u
    WHERE u.activo = TRUE
      AND (
          (u.auth_user_id IS NOT NULL AND u.auth_user_id = auth.uid())
          OR LOWER(COALESCE(u.correo, '')) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
      )
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.boletas_rol_actual()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT LOWER(r.codigo)
    FROM public.usuarios u
    JOIN public.roles r ON r.id = u.rol_id
    WHERE u.id = public.boletas_usuario_actual_id()
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.boletas_puede_ver()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(public.boletas_rol_actual() IN ('admin', 'planilla', 'rrhh', 'gerencia'), FALSE)
$$;

CREATE OR REPLACE FUNCTION public.boletas_puede_operar()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(public.boletas_rol_actual() IN ('admin', 'planilla', 'rrhh'), FALSE)
$$;

CREATE OR REPLACE FUNCTION public.boletas_puede_administrar_config()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(public.boletas_rol_actual() IN ('admin', 'planilla'), FALSE)
$$;

-- ----------------------------------------------------------------------------
-- 1. Extensiones mínimas a tablas maestras existentes
-- ----------------------------------------------------------------------------

-- 1.1 Tipos de documento: código SUNAT de 2 dígitos para R08 y nombres PLAME
ALTER TABLE public.tipos_documento
    ADD COLUMN IF NOT EXISTS codigo_sunat VARCHAR(4) DEFAULT NULL;

UPDATE public.tipos_documento
SET codigo_sunat = CASE
    WHEN UPPER(codigo) IN ('DNI', '01') OR UPPER(nombre) LIKE '%DNI%' OR UPPER(nombre) LIKE '%IDENTIDAD%' THEN '01'
    WHEN UPPER(codigo) IN ('CE', 'C.E.', 'CEX', '04') OR UPPER(nombre) LIKE '%EXTRANJER%' THEN '04'
    WHEN UPPER(codigo) IN ('PAS', 'PASAPORTE', '07') OR UPPER(nombre) LIKE '%PASAPORTE%' THEN '07'
    WHEN UPPER(codigo) IN ('PTP', 'CPP', '09', '23') OR UPPER(nombre) LIKE '%PTP%' OR UPPER(nombre) LIKE '%PERMANENCIA%' THEN '09'
    ELSE COALESCE(codigo_sunat, '01')
END
WHERE codigo_sunat IS NULL;

-- 1.2 Personas: condición domiciliaria y otros empleadores de 5ta categoría
ALTER TABLE public.personas
    ADD COLUMN IF NOT EXISTS condicion_domicilio VARCHAR(30) NOT NULL DEFAULT 'Domiciliado',
    ADD COLUMN IF NOT EXISTS otros_empleadores_quinta BOOLEAN NOT NULL DEFAULT FALSE;

-- 1.3 Sistemas de pensión: permitir NINGUNO, nombre oficial de boleta y aliases de planilla
DO $$
DECLARE
    v_conname TEXT;
BEGIN
    SELECT c.conname INTO v_conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'sistemas_pension'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%tipo%';

    IF v_conname IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.sistemas_pension DROP CONSTRAINT %I', v_conname);
    END IF;
END $$;

ALTER TABLE public.sistemas_pension
    ADD CONSTRAINT sistemas_pension_tipo_check CHECK (tipo IN ('ONP', 'AFP', 'NINGUNO'));

ALTER TABLE public.sistemas_pension
    ADD COLUMN IF NOT EXISTS nombre_boleta VARCHAR(150) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS aliases_planilla TEXT[] NOT NULL DEFAULT '{}';

INSERT INTO public.sistemas_pension (nombre, tipo, nombre_boleta, aliases_planilla)
SELECT 'SIN RÉGIMEN PENSIONARIO', 'NINGUNO', 'SIN RÉGIMEN PENSIONARIO', ARRAY['-', '0', 'NINGUNO', 'SIN REGIMEN']
WHERE NOT EXISTS (SELECT 1 FROM public.sistemas_pension WHERE tipo = 'NINGUNO');

UPDATE public.sistemas_pension
SET
    nombre_boleta = COALESCE(nombre_boleta,
        CASE
            WHEN tipo = 'ONP' THEN 'DL 19990 - SIST NAC DE PENSIONES'
            WHEN UPPER(nombre) LIKE '%PRIMA%' THEN 'SPP - PRIMA'
            WHEN UPPER(nombre) LIKE '%INTEGRA%' THEN 'SPP - INTEGRA'
            WHEN UPPER(nombre) LIKE '%PROFUTURO%' THEN 'SPP - PROFUTURO'
            WHEN UPPER(nombre) LIKE '%HABITAT%' THEN 'SPP - HABITAT'
            ELSE UPPER(nombre)
        END
    ),
    aliases_planilla = CASE
        WHEN array_length(aliases_planilla, 1) IS NOT NULL AND array_length(aliases_planilla, 1) > 0 THEN aliases_planilla
        WHEN tipo = 'ONP' THEN ARRAY['ONP', 'SNP', 'DL 19990']
        WHEN UPPER(nombre) LIKE '%PRIMA%' THEN ARRAY['PRIM', 'PRIF', 'PRIMA']
        WHEN UPPER(nombre) LIKE '%INTEGRA%' THEN ARRAY['INTM', 'INTF', 'INTEGRA']
        WHEN UPPER(nombre) LIKE '%PROFUTURO%' THEN ARRAY['PROM', 'PROF', 'PROFUTURO']
        WHEN UPPER(nombre) LIKE '%HABITAT%' THEN ARRAY['HABM', 'HABF', 'HABITAT']
        ELSE aliases_planilla
    END;

-- 1.4 Empresas internas: aliases observados en columna B de planilla Excel
ALTER TABLE public.empresas_internas
    ADD COLUMN IF NOT EXISTS aliases_planilla TEXT[] NOT NULL DEFAULT '{}';

UPDATE public.empresas_internas
SET aliases_planilla = ARRAY['GRUPO BAX', 'GRUPO BAX SAC', 'GRUPO BAX S.A.C.']
WHERE ruc = '20545781485' AND (aliases_planilla IS NULL OR array_length(aliases_planilla, 1) IS NULL);

UPDATE public.empresas_internas
SET aliases_planilla = ARRAY['BAX SAC', 'BAX S.A.C.', 'BAX']
WHERE ruc = '20545781728' AND (aliases_planilla IS NULL OR array_length(aliases_planilla, 1) IS NULL);

UPDATE public.empresas_internas
SET aliases_planilla = ARRAY['OFFICE MAC', 'OFFICE MAC SAC', 'OFFICE MAC S.A.C.']
WHERE ruc = '20545817935' AND (aliases_planilla IS NULL OR array_length(aliases_planilla, 1) IS NULL);

-- ----------------------------------------------------------------------------
-- 2. Catálogos y configuración con vigencia
-- ----------------------------------------------------------------------------

-- 2.1 Firmas autorizadas por empresa con vigencia (archivos en bucket privado boletas-firmas)
CREATE TABLE IF NOT EXISTS public.empresa_firmas_vigencia (
    id INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    empresa_interna_id INT NOT NULL REFERENCES public.empresas_internas(id) ON DELETE RESTRICT,
    firmante_nombre VARCHAR(150) NOT NULL,
    firmante_cargo VARCHAR(120) DEFAULT 'GERENTE',
    storage_path TEXT NOT NULL,
    vigente_desde DATE NOT NULL,
    vigente_hasta DATE DEFAULT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde)
);

CREATE INDEX IF NOT EXISTS idx_empresa_firmas_vigencia_emp ON public.empresa_firmas_vigencia(empresa_interna_id, vigente_desde DESC);

-- 2.2 Parámetros de cálculo con vigencia (RMV, tasa EsSalud, básico de referencia)
CREATE TABLE IF NOT EXISTS public.boletas_parametros_vigencia (
    id INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    clave VARCHAR(60) NOT NULL CHECK (clave IN ('RMV', 'ESSALUD_TASA', 'BASICO_REFERENCIA_JORNADA')),
    valor_numerico NUMERIC(12, 4) NOT NULL CHECK (valor_numerico > 0),
    vigente_desde DATE NOT NULL,
    vigente_hasta DATE DEFAULT NULL,
    observacion TEXT DEFAULT NULL,
    creado_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde),
    CONSTRAINT uk_boletas_parametro_clave_desde UNIQUE (clave, vigente_desde)
);

INSERT INTO public.boletas_parametros_vigencia (clave, valor_numerico, vigente_desde, vigente_hasta, observacion)
VALUES
    ('RMV', 1130.0000, '2025-01-01', '2026-09-30', 'RMV vigente hasta setiembre 2026 (piso EsSalud S/ 101.70)'),
    ('RMV', 1230.0000, '2026-10-01', NULL, 'RMV vigente desde octubre 2026 (piso EsSalud S/ 110.70)'),
    ('ESSALUD_TASA', 0.0900, '2020-01-01', NULL, 'Tasa ordinaria EsSalud 9%'),
    ('BASICO_REFERENCIA_JORNADA', 1130.0000, '2025-01-01', '2026-09-30', 'Básico de referencia para estimar jornada diaria hasta setiembre 2026'),
    ('BASICO_REFERENCIA_JORNADA', 1230.0000, '2026-10-01', NULL, 'Básico de referencia para estimar jornada diaria desde octubre 2026')
ON CONFLICT (clave, vigente_desde) DO NOTHING;

-- 2.3 Calendario laboral (feriados nacionales y por empresa)
CREATE TABLE IF NOT EXISTS public.calendario_feriados (
    id INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    fecha DATE NOT NULL,
    nombre VARCHAR(150) NOT NULL,
    empresa_interna_id INT DEFAULT NULL REFERENCES public.empresas_internas(id) ON DELETE CASCADE,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_calendario_feriado_fecha_emp UNIQUE NULLS NOT DISTINCT (fecha, empresa_interna_id)
);

CREATE INDEX IF NOT EXISTS idx_calendario_feriados_fecha ON public.calendario_feriados(fecha);

INSERT INTO public.calendario_feriados (fecha, nombre, empresa_interna_id, activo)
VALUES
    ('2026-01-01', 'Año Nuevo', NULL, TRUE),
    ('2026-04-02', 'Jueves Santo', NULL, TRUE),
    ('2026-04-03', 'Viernes Santo', NULL, TRUE),
    ('2026-05-01', 'Día del Trabajo', NULL, TRUE),
    ('2026-06-07', 'Batalla de Arica y Día de la Bandera', NULL, TRUE),
    ('2026-06-29', 'San Pedro y San Pablo', NULL, TRUE),
    ('2026-07-23', 'Día de la Fuerza Aérea del Perú', NULL, TRUE),
    ('2026-07-28', 'Fiestas Patrias', NULL, TRUE),
    ('2026-07-29', 'Fiestas Patrias', NULL, TRUE),
    ('2026-08-06', 'Batalla de Junín', NULL, TRUE),
    ('2026-08-30', 'Santa Rosa de Lima', NULL, TRUE),
    ('2026-10-08', 'Combate de Angamos', NULL, TRUE),
    ('2026-11-01', 'Día de Todos los Santos', NULL, TRUE),
    ('2026-12-08', 'Inmaculada Concepción', NULL, TRUE),
    ('2026-12-09', 'Batalla de Ayacucho', NULL, TRUE),
    ('2026-12-25', 'Navidad', NULL, TRUE)
ON CONFLICT (fecha, empresa_interna_id) DO NOTHING;

-- 2.4 Catálogo maestro de conceptos R08 (códigos texto de 4 posiciones)
CREATE TABLE IF NOT EXISTS public.boletas_conceptos_catalogo (
    codigo CHAR(4) PRIMARY KEY,
    nombre VARCHAR(180) NOT NULL,
    seccion VARCHAR(30) NOT NULL CHECK (seccion IN ('INGRESO', 'DESCUENTO', 'APORTE_TRABAJADOR', 'APORTE_EMPLEADOR')),
    afecto_essalud BOOLEAN NOT NULL DEFAULT FALSE,
    activo BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO public.boletas_conceptos_catalogo (codigo, nombre, seccion, afecto_essalud)
VALUES
    -- Ingresos estándar SUNAT / PLAME
    ('0121', 'REMUNERACIÓN O JORNAL BÁSICO', 'INGRESO', TRUE),
    ('0201', 'ASIGNACIÓN FAMILIAR', 'INGRESO', TRUE),
    ('0105', 'TRABAJO EN SOBRETIEMPO (HORAS EXTRAS) 25%', 'INGRESO', TRUE),
    ('0106', 'TRABAJO EN SOBRETIEMPO (HORAS EXTRAS) 35%', 'INGRESO', TRUE),
    ('0107', 'TRABAJO EN DÍA FERIADO O DÍA DE DESCANSO', 'INGRESO', TRUE),
    ('0118', 'REMUNERACIÓN VACACIONAL', 'INGRESO', TRUE),
    ('0909', 'MOV SUPEDIT A ASIST CUBRE TRASLADO', 'INGRESO', FALSE),
    ('0914', 'REFRIGERIO QUE NO ES ALIMENTACIÓN PRINCIPAL', 'INGRESO', FALSE),
    ('0915', 'SUBSIDIOS POR MATERNIDAD', 'INGRESO', FALSE),
    ('0916', 'SUBSIDIOS DE INCAPACIDAD POR ENFERMEDAD', 'INGRESO', FALSE),
    -- Conceptos propios (rangos 10xx; nombre específico puede definirse en boletas_conceptos_empresa)
    ('1001', 'REINTEGRO REMUNERATIVO', 'INGRESO', TRUE),
    ('1002', 'BONIFICACIÓN EXTRAORDINARIA NO REMUNERATIVA', 'INGRESO', FALSE),
    ('1004', 'BONIFICACIÓN NOCTURNA', 'INGRESO', TRUE),
    ('1005', 'SERVICIO ESPECIAL / REINTEGRO REMUNERATIVO', 'INGRESO', TRUE),
    ('1006', 'SERVICIO ESPECIAL / BONIFICACIÓN', 'INGRESO', TRUE),
    -- Descuentos
    ('0701', 'ADELANTO', 'DESCUENTO', FALSE),
    ('0703', 'DESCUENTO AUTORIZADO U ORDENADO POR MANDATO JUDICIAL', 'DESCUENTO', FALSE),
    ('0706', 'OTROS DESCUENTOS NO DEDUCIBLES DE LA BASE IMPONIBLE', 'DESCUENTO', FALSE),
    -- Aportes del trabajador
    ('0601', 'COMISIÓN AFP PORCENTUAL', 'APORTE_TRABAJADOR', FALSE),
    ('0605', 'RENTA QUINTA CATEGORÍA RETENCIONES', 'APORTE_TRABAJADOR', FALSE),
    ('0606', 'PRIMA DE SEGURO AFP', 'APORTE_TRABAJADOR', FALSE),
    ('0607', 'SISTEMA NAC. DE PENSIONES DL 19990', 'APORTE_TRABAJADOR', FALSE),
    ('0608', 'SPP - APORTACIÓN OBLIGATORIA', 'APORTE_TRABAJADOR', FALSE),
    -- Aportes del empleador (excluye 0809, 0813 y 0814)
    ('0803', 'PÓLIZA DE SEGURO - D. LEG. 688', 'APORTE_EMPLEADOR', FALSE),
    ('0804', 'ESSALUD(REGULAR CBSSP AGRAR/AC)TRAB', 'APORTE_EMPLEADOR', FALSE),
    ('0805', 'SCTR PENSIONES', 'APORTE_EMPLEADOR', FALSE),
    ('0810', 'EPS - SEGURO COMPLEMENTARIO DE TRAB', 'APORTE_EMPLEADOR', FALSE)
ON CONFLICT (codigo) DO NOTHING;

-- 2.5 Códigos propios por RUC / Empresa con vigencia
CREATE TABLE IF NOT EXISTS public.boletas_conceptos_empresa (
    id INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    empresa_interna_id INT NOT NULL REFERENCES public.empresas_internas(id) ON DELETE RESTRICT,
    clave_origen VARCHAR(30) NOT NULL CHECK (clave_origen IN (
        'Z_NOCTURNO', 'AD_SERV_ESP', 'AG_REINTEGRO', 'AS_BONO_EXT', 'AH_DEV_5TA', 'AI_UTILIDADES'
    )),
    codigo CHAR(4) DEFAULT NULL,
    nombre_boleta VARCHAR(180) NOT NULL,
    afecto_essalud BOOLEAN NOT NULL DEFAULT TRUE,
    estado VARCHAR(20) NOT NULL DEFAULT 'POR_CONFIRMAR' CHECK (estado IN ('CONFIRMADO', 'POR_CONFIRMAR')),
    vigente_desde DATE NOT NULL DEFAULT '2026-01-01',
    vigente_hasta DATE DEFAULT NULL,
    confirmado_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    confirmado_en TIMESTAMPTZ DEFAULT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_boleta_concepto_emp_clave_desde UNIQUE (empresa_interna_id, clave_origen, vigente_desde)
);

-- Semilla de códigos propios observados en R08 por RUC (Office Mac Z y AD en POR_CONFIRMAR)
INSERT INTO public.boletas_conceptos_empresa (empresa_interna_id, clave_origen, codigo, nombre_boleta, afecto_essalud, estado, vigente_desde)
SELECT e.id, s.clave_origen, s.codigo, s.nombre_boleta, s.afecto_essalud, s.estado, DATE '2026-01-01'
FROM public.empresas_internas e
JOIN (
    VALUES
        -- Grupo Bax S.A.C. (20545781485)
        ('20545781485', 'Z_NOCTURNO',   '1004', 'BONIFICACIÓN NOCTURNA',                         TRUE,  'CONFIRMADO'),
        ('20545781485', 'AD_SERV_ESP',  '1006', 'SERVICIO ESPECIAL REMUNERATIVO',                TRUE,  'CONFIRMADO'),
        ('20545781485', 'AG_REINTEGRO', '1005', 'REINTEGRO REMUNERATIVO',                        TRUE,  'CONFIRMADO'),
        ('20545781485', 'AS_BONO_EXT',  '1002', 'BONIFICACIÓN EXTRAORDINARIA NO REMUNERATIVA',   FALSE, 'CONFIRMADO'),
        -- Bax S.A.C. (20545781728)
        ('20545781728', 'Z_NOCTURNO',   '1004', 'BONIFICACIÓN NOCTURNA',                         TRUE,  'CONFIRMADO'),
        ('20545781728', 'AD_SERV_ESP',  '1005', 'SERVICIO ESPECIAL REMUNERATIVO',                TRUE,  'CONFIRMADO'),
        ('20545781728', 'AG_REINTEGRO', '1001', 'REINTEGRO REMUNERATIVO',                        TRUE,  'CONFIRMADO'),
        ('20545781728', 'AS_BONO_EXT',  '1006', 'BONIFICACIÓN EXTRAORDINARIA NO REMUNERATIVA',   FALSE, 'CONFIRMADO'),
        -- Office Mac S.A.C. (20545817935) -> Z y AD en POR_CONFIRMAR
        ('20545817935', 'Z_NOCTURNO',   NULL,   'BONIFICACIÓN NOCTURNA (POR CONFIRMAR)',         TRUE,  'POR_CONFIRMAR'),
        ('20545817935', 'AD_SERV_ESP',  NULL,   'SERVICIO ESPECIAL REMUNERATIVO (POR CONFIRMAR)',TRUE,  'POR_CONFIRMAR'),
        ('20545817935', 'AG_REINTEGRO', '1006', 'REINTEGRO REMUNERATIVO',                        TRUE,  'CONFIRMADO'),
        ('20545817935', 'AS_BONO_EXT',  '1002', 'BONIFICACIÓN EXTRAORDINARIA NO REMUNERATIVA',   FALSE, 'CONFIRMADO')
) AS s(ruc, clave_origen, codigo, nombre_boleta, afecto_essalud, estado)
    ON e.ruc = s.ruc
ON CONFLICT (empresa_interna_id, clave_origen, vigente_desde) DO NOTHING;

-- 2.6 Catálogo de tipos de suspensión SUNAT
CREATE TABLE IF NOT EXISTS public.catalogo_tipos_suspension (
    codigo VARCHAR(4) PRIMARY KEY,
    nombre VARCHAR(180) NOT NULL,
    categoria VARCHAR(30) NOT NULL CHECK (categoria IN ('SANCION', 'SIN_GOCE', 'FALTA', 'DESCANSO_MEDICO', 'SUBSIDIO', 'VACACIONES', 'CON_GOCE')),
    es_subsidio BOOLEAN NOT NULL DEFAULT FALSE,
    activo BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO public.catalogo_tipos_suspension (codigo, nombre, categoria, es_subsidio)
VALUES
    ('01', 'S.P. SANCIÓN DISCIPLINARIA', 'SANCION', FALSE),
    ('05', 'S.P. PERMISO O LICENCIA SIN GOCE DE HABER', 'SIN_GOCE', FALSE),
    ('07', 'S.P. FALTA NO JUSTIFICADA', 'FALTA', FALSE),
    ('20', 'S.I. ENFERMEDAD O ACCIDENTE (PRIMEROS 20 DÍAS)', 'DESCANSO_MEDICO', FALSE),
    ('21', 'S.I. INCAPACIDAD TEMPORAL (SUBSIDIADO)', 'SUBSIDIO', TRUE),
    ('22', 'S.I. MATERNIDAD - PRE Y POST NATAL (SUBSIDIADO)', 'SUBSIDIO', TRUE),
    ('23', 'S.I. DESCANSO VACACIONAL', 'VACACIONES', FALSE),
    ('26', 'S.I. LICENCIA CON GOCE DE HABER', 'CON_GOCE', FALSE),
    ('28', 'S.I. DÍAS COMPENSADOS POR PATERNIDAD', 'CON_GOCE', FALSE),
    ('32', 'S.I. LICENCIA POR FALLECIMIENTO DE FAMILIAR', 'CON_GOCE', FALSE)
ON CONFLICT (codigo) DO NOTHING;

-- 2.7 Jornada confirmada por vínculo laboral con vigencia
CREATE TABLE IF NOT EXISTS public.vinculo_jornadas_vigencia (
    id INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    vinculo_laboral_id INT NOT NULL REFERENCES public.vinculos_laborales(id) ON DELETE CASCADE,
    horas_diarias NUMERIC(4, 2) NOT NULL CHECK (horas_diarias > 0 AND horas_diarias <= 24),
    horas_mensuales_fijas NUMERIC(5, 2) DEFAULT NULL,
    origen VARCHAR(30) NOT NULL DEFAULT 'MANUAL' CHECK (origen IN ('MAESTRO', 'ESTIMADO_CONFIRMADO', 'MANUAL')),
    vigente_desde DATE NOT NULL,
    vigente_hasta DATE DEFAULT NULL,
    observacion TEXT DEFAULT NULL,
    confirmado_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    confirmado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde),
    CONSTRAINT uk_vinculo_jornada_desde UNIQUE (vinculo_laboral_id, vigente_desde)
);

CREATE INDEX IF NOT EXISTS idx_vinculo_jornadas_vinculo ON public.vinculo_jornadas_vigencia(vinculo_laboral_id, vigente_desde DESC);

-- ----------------------------------------------------------------------------
-- 3. Tablas operativas mensuales R08
-- ----------------------------------------------------------------------------

-- 3.1 Periodo mensual
CREATE TABLE IF NOT EXISTS public.boletas_periodos (
    id INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    anio SMALLINT NOT NULL CHECK (anio BETWEEN 2020 AND 2100),
    mes SMALLINT NOT NULL CHECK (mes BETWEEN 1 AND 12),
    estado VARCHAR(20) NOT NULL DEFAULT 'ABIERTO' CHECK (estado IN ('ABIERTO', 'EN_PROCESO', 'CERRADO')),
    empresas_incluidas INT[] NOT NULL DEFAULT '{}',
    observaciones TEXT DEFAULT NULL,
    creado_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_boletas_periodo_anio_mes UNIQUE (anio, mes)
);

-- 3.2 Seguros mensuales por empresa (confirmación expresa por periodo)
CREATE TABLE IF NOT EXISTS public.boletas_seguros_mensuales (
    id INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    periodo_id INT NOT NULL REFERENCES public.boletas_periodos(id) ON DELETE CASCADE,
    empresa_interna_id INT NOT NULL REFERENCES public.empresas_internas(id) ON DELETE RESTRICT,
    vida_ley_0803 NUMERIC(10, 2) DEFAULT NULL CHECK (vida_ley_0803 IS NULL OR vida_ley_0803 >= 0),
    sctr_pension_0805 NUMERIC(10, 2) DEFAULT NULL CHECK (sctr_pension_0805 IS NULL OR sctr_pension_0805 >= 0),
    sctr_salud_0810 NUMERIC(10, 2) DEFAULT NULL CHECK (sctr_salud_0810 IS NULL OR sctr_salud_0810 >= 0),
    confirmado BOOLEAN NOT NULL DEFAULT FALSE,
    confirmado_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    confirmado_en TIMESTAMPTZ DEFAULT NULL,
    version INT NOT NULL DEFAULT 1,
    copiado_de_periodo_id INT DEFAULT NULL REFERENCES public.boletas_periodos(id) ON DELETE SET NULL,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_boletas_seguros_periodo_emp UNIQUE (periodo_id, empresa_interna_id)
);

-- 3.3 Lotes de importación Excel (sin almacenar binario en Storage)
CREATE TABLE IF NOT EXISTS public.boletas_importaciones (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    periodo_id INT NOT NULL REFERENCES public.boletas_periodos(id) ON DELETE CASCADE,
    nombre_archivo VARCHAR(255) NOT NULL,
    archivo_hash VARCHAR(64) NOT NULL,
    hoja_detectada VARCHAR(100) NOT NULL,
    titulo_b2 TEXT DEFAULT NULL,
    variante_detectada VARCHAR(30) NOT NULL CHECK (variante_detectada IN ('ANTIGUA', 'NUEVA_ASISTENCIA_PERFECTA')),
    total_filas_leidas INT NOT NULL DEFAULT 0,
    resumen_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    advertencias_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    estado VARCHAR(30) NOT NULL DEFAULT 'VALIDADO' CHECK (estado IN ('VALIDADO', 'ERROR_ESTRUCTURA')),
    importado_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_boletas_importaciones_periodo ON public.boletas_importaciones(periodo_id, creado_en DESC);

-- 3.4 Filas operativas por periodo y empresa/vínculo
CREATE TABLE IF NOT EXISTS public.boletas_filas (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    periodo_id INT NOT NULL REFERENCES public.boletas_periodos(id) ON DELETE CASCADE,
    importacion_id BIGINT NOT NULL REFERENCES public.boletas_importaciones(id) ON DELETE CASCADE,
    empresa_interna_id INT DEFAULT NULL REFERENCES public.empresas_internas(id) ON DELETE RESTRICT,
    empresa_excel VARCHAR(120) DEFAULT NULL,
    fila_excel INT NOT NULL,
    documento_excel VARCHAR(30) DEFAULT NULL,
    nombre_excel VARCHAR(200) DEFAULT NULL,
    clave_unica VARCHAR(120) NOT NULL, -- vinculo:<id> o raw:<emp>:<doc>:<fila>
    persona_id INT DEFAULT NULL REFERENCES public.personas(id) ON DELETE SET NULL,
    vinculo_laboral_id INT DEFAULT NULL REFERENCES public.vinculos_laborales(id) ON DELETE SET NULL,
    estado_vinculacion VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado_vinculacion IN (
        'VINCULADO', 'SIN_EMPRESA', 'SIN_DOCUMENTO', 'NO_ENCONTRADO', 'AMBIGUO', 'DUPLICADO_EXCEL', 'FECHA_INCOMPATIBLE'
    )),
    hash_datos_relevantes VARCHAR(64) NOT NULL,
    datos_excel_compact JSONB NOT NULL DEFAULT '{}'::jsonb,
    decisiones_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    lineas_calculadas JSONB NOT NULL DEFAULT '[]'::jsonb,
    suspensiones_calculadas JSONB NOT NULL DEFAULT '[]'::jsonb,
    totales_calculados JSONB NOT NULL DEFAULT '{}'::jsonb,
    estado VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('LISTO', 'PENDIENTE', 'CESE_LIQUIDACION', 'GENERADO')),
    motivos_pendientes JSONB NOT NULL DEFAULT '[]'::jsonb,
    advertencias_calculo JSONB NOT NULL DEFAULT '[]'::jsonb,
    requiere_reconfirmacion BOOLEAN NOT NULL DEFAULT FALSE,
    version_vigente INT NOT NULL DEFAULT 0,
    actualizado_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_boletas_filas_periodo_clave UNIQUE (periodo_id, clave_unica)
);

CREATE INDEX IF NOT EXISTS idx_boletas_filas_periodo_estado ON public.boletas_filas(periodo_id, empresa_interna_id, estado);
CREATE INDEX IF NOT EXISTS idx_boletas_filas_vinculo ON public.boletas_filas(vinculo_laboral_id, periodo_id);
CREATE INDEX IF NOT EXISTS idx_boletas_filas_persona ON public.boletas_filas(persona_id, periodo_id);

-- 3.5 Emisiones versionadas e inmutables (Snapshot JSONB -> 0 bytes PDF en Storage)
CREATE TABLE IF NOT EXISTS public.boletas_emisiones (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    boleta_fila_id BIGINT NOT NULL REFERENCES public.boletas_filas(id) ON DELETE CASCADE,
    periodo_id INT NOT NULL REFERENCES public.boletas_periodos(id) ON DELETE RESTRICT,
    empresa_interna_id INT NOT NULL REFERENCES public.empresas_internas(id) ON DELETE RESTRICT,
    persona_id INT NOT NULL REFERENCES public.personas(id) ON DELETE RESTRICT,
    vinculo_laboral_id INT NOT NULL REFERENCES public.vinculos_laborales(id) ON DELETE RESTRICT,
    version INT NOT NULL DEFAULT 1,
    es_vigente BOOLEAN NOT NULL DEFAULT TRUE,
    template_version VARCHAR(20) NOT NULL DEFAULT 'R08-v1',
    nombre_archivo_plame VARCHAR(120) NOT NULL,
    firma_vigencia_id INT DEFAULT NULL REFERENCES public.empresa_firmas_vigencia(id) ON DELETE RESTRICT,
    snapshot_boleta JSONB NOT NULL,
    motivo_reemision TEXT DEFAULT NULL,
    emitido_por_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    emitido_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_boletas_emisiones_fila_version UNIQUE (boleta_fila_id, version)
);

CREATE INDEX IF NOT EXISTS idx_boletas_emisiones_periodo_emp ON public.boletas_emisiones(periodo_id, empresa_interna_id, es_vigente);
CREATE INDEX IF NOT EXISTS idx_boletas_emisiones_vinculo ON public.boletas_emisiones(vinculo_laboral_id, periodo_id);

-- 3.6 Auditoría inmutable de cambios y decisiones
CREATE TABLE IF NOT EXISTS public.boletas_auditoria (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    periodo_id INT DEFAULT NULL REFERENCES public.boletas_periodos(id) ON DELETE CASCADE,
    boleta_fila_id BIGINT DEFAULT NULL REFERENCES public.boletas_filas(id) ON DELETE SET NULL,
    accion VARCHAR(50) NOT NULL,
    campo VARCHAR(80) DEFAULT NULL,
    valor_anterior JSONB DEFAULT NULL,
    valor_nuevo JSONB DEFAULT NULL,
    motivo TEXT DEFAULT NULL,
    version INT DEFAULT NULL,
    usuario_id INT REFERENCES public.usuarios(id) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_boletas_auditoria_periodo ON public.boletas_auditoria(periodo_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_boletas_auditoria_fila ON public.boletas_auditoria(boleta_fila_id, creado_en DESC);

-- ----------------------------------------------------------------------------
-- 4. Bucket privado para firmas autorizadas (Storage < 1 MB)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'boletas-firmas',
    'boletas-firmas',
    FALSE,
    1048576, -- 1 MB máx por imagen de firma
    ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Políticas de Storage para bucket privado boletas-firmas
DROP POLICY IF EXISTS "boletas_firmas_storage_select" ON storage.objects;
CREATE POLICY "boletas_firmas_storage_select"
ON storage.objects FOR SELECT
TO authenticated
USING (bucket_id = 'boletas-firmas' AND public.boletas_puede_ver());

DROP POLICY IF EXISTS "boletas_firmas_storage_insert" ON storage.objects;
CREATE POLICY "boletas_firmas_storage_insert"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'boletas-firmas' AND public.boletas_puede_administrar_config());

DROP POLICY IF EXISTS "boletas_firmas_storage_update" ON storage.objects;
CREATE POLICY "boletas_firmas_storage_update"
ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id = 'boletas-firmas' AND public.boletas_puede_administrar_config());

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS) en todas las tablas del módulo R08
-- ----------------------------------------------------------------------------
ALTER TABLE public.empresa_firmas_vigencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boletas_parametros_vigencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendario_feriados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boletas_conceptos_catalogo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boletas_conceptos_empresa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogo_tipos_suspension ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vinculo_jornadas_vigencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boletas_periodos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boletas_seguros_mensuales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boletas_importaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boletas_filas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boletas_emisiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boletas_auditoria ENABLE ROW LEVEL SECURITY;

-- Políticas de configuración restringida (SELECT: ver, WRITE: admin/planilla)
DROP POLICY IF EXISTS "boletas_firmas_select" ON public.empresa_firmas_vigencia;
CREATE POLICY "boletas_firmas_select" ON public.empresa_firmas_vigencia FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_firmas_write" ON public.empresa_firmas_vigencia;
CREATE POLICY "boletas_firmas_write" ON public.empresa_firmas_vigencia FOR ALL USING (public.boletas_puede_administrar_config()) WITH CHECK (public.boletas_puede_administrar_config());

DROP POLICY IF EXISTS "boletas_parametros_select" ON public.boletas_parametros_vigencia;
CREATE POLICY "boletas_parametros_select" ON public.boletas_parametros_vigencia FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_parametros_write" ON public.boletas_parametros_vigencia;
CREATE POLICY "boletas_parametros_write" ON public.boletas_parametros_vigencia FOR ALL USING (public.boletas_puede_administrar_config()) WITH CHECK (public.boletas_puede_administrar_config());

DROP POLICY IF EXISTS "boletas_feriados_select" ON public.calendario_feriados;
CREATE POLICY "boletas_feriados_select" ON public.calendario_feriados FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_feriados_write" ON public.calendario_feriados;
CREATE POLICY "boletas_feriados_write" ON public.calendario_feriados FOR ALL USING (public.boletas_puede_administrar_config()) WITH CHECK (public.boletas_puede_administrar_config());

DROP POLICY IF EXISTS "boletas_conceptos_cat_select" ON public.boletas_conceptos_catalogo;
CREATE POLICY "boletas_conceptos_cat_select" ON public.boletas_conceptos_catalogo FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_conceptos_cat_write" ON public.boletas_conceptos_catalogo;
CREATE POLICY "boletas_conceptos_cat_write" ON public.boletas_conceptos_catalogo FOR ALL USING (public.boletas_puede_administrar_config()) WITH CHECK (public.boletas_puede_administrar_config());

DROP POLICY IF EXISTS "boletas_conceptos_emp_select" ON public.boletas_conceptos_empresa;
CREATE POLICY "boletas_conceptos_emp_select" ON public.boletas_conceptos_empresa FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_conceptos_emp_write" ON public.boletas_conceptos_empresa;
CREATE POLICY "boletas_conceptos_emp_write" ON public.boletas_conceptos_empresa FOR ALL USING (public.boletas_puede_administrar_config()) WITH CHECK (public.boletas_puede_administrar_config());

DROP POLICY IF EXISTS "boletas_susp_cat_select" ON public.catalogo_tipos_suspension;
CREATE POLICY "boletas_susp_cat_select" ON public.catalogo_tipos_suspension FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_susp_cat_write" ON public.catalogo_tipos_suspension;
CREATE POLICY "boletas_susp_cat_write" ON public.catalogo_tipos_suspension FOR ALL USING (public.boletas_puede_administrar_config()) WITH CHECK (public.boletas_puede_administrar_config());

-- Políticas operativas (SELECT: admin/planilla/rrhh/gerencia, WRITE: admin/planilla/rrhh)
DROP POLICY IF EXISTS "boletas_jornadas_select" ON public.vinculo_jornadas_vigencia;
CREATE POLICY "boletas_jornadas_select" ON public.vinculo_jornadas_vigencia FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_jornadas_write" ON public.vinculo_jornadas_vigencia;
CREATE POLICY "boletas_jornadas_write" ON public.vinculo_jornadas_vigencia FOR ALL USING (public.boletas_puede_operar()) WITH CHECK (public.boletas_puede_operar());

DROP POLICY IF EXISTS "boletas_periodos_select" ON public.boletas_periodos;
CREATE POLICY "boletas_periodos_select" ON public.boletas_periodos FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_periodos_write" ON public.boletas_periodos;
CREATE POLICY "boletas_periodos_write" ON public.boletas_periodos FOR ALL USING (public.boletas_puede_operar()) WITH CHECK (public.boletas_puede_operar());

DROP POLICY IF EXISTS "boletas_seguros_select" ON public.boletas_seguros_mensuales;
CREATE POLICY "boletas_seguros_select" ON public.boletas_seguros_mensuales FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_seguros_write" ON public.boletas_seguros_mensuales;
CREATE POLICY "boletas_seguros_write" ON public.boletas_seguros_mensuales FOR ALL USING (public.boletas_puede_operar()) WITH CHECK (public.boletas_puede_operar());

DROP POLICY IF EXISTS "boletas_importaciones_select" ON public.boletas_importaciones;
CREATE POLICY "boletas_importaciones_select" ON public.boletas_importaciones FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_importaciones_write" ON public.boletas_importaciones;
CREATE POLICY "boletas_importaciones_write" ON public.boletas_importaciones FOR ALL USING (public.boletas_puede_operar()) WITH CHECK (public.boletas_puede_operar());

DROP POLICY IF EXISTS "boletas_filas_select" ON public.boletas_filas;
CREATE POLICY "boletas_filas_select" ON public.boletas_filas FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_filas_write" ON public.boletas_filas;
CREATE POLICY "boletas_filas_write" ON public.boletas_filas FOR ALL USING (public.boletas_puede_operar()) WITH CHECK (public.boletas_puede_operar());

DROP POLICY IF EXISTS "boletas_emisiones_select" ON public.boletas_emisiones;
CREATE POLICY "boletas_emisiones_select" ON public.boletas_emisiones FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_emisiones_write" ON public.boletas_emisiones;
CREATE POLICY "boletas_emisiones_write" ON public.boletas_emisiones FOR ALL USING (public.boletas_puede_operar()) WITH CHECK (public.boletas_puede_operar());

DROP POLICY IF EXISTS "boletas_auditoria_select" ON public.boletas_auditoria;
CREATE POLICY "boletas_auditoria_select" ON public.boletas_auditoria FOR SELECT USING (public.boletas_puede_ver());
DROP POLICY IF EXISTS "boletas_auditoria_insert" ON public.boletas_auditoria;
CREATE POLICY "boletas_auditoria_insert" ON public.boletas_auditoria FOR INSERT WITH CHECK (public.boletas_puede_operar());
