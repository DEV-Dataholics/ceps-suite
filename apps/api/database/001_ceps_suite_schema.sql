-- CEPS Suite MySQL 8 Schema (DDL-00)
CREATE TABLE IF NOT EXISTS ceps_zonas (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    codigo VARCHAR(30) NOT NULL,
    nombre VARCHAR(120) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_ceps_zona_codigo (codigo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_plantas (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    zona_id BIGINT UNSIGNED NOT NULL,
    codigo_planta VARCHAR(30) NOT NULL,
    nombre VARCHAR(150) NOT NULL,
    codigo_matutino VARCHAR(40) NULL,
    codigo_nocturno VARCHAR(40) NULL,
    cruza_medianoche TINYINT(1) NOT NULL DEFAULT 0,
    latitud DECIMAL(10,7) NULL,
    longitud DECIMAL(10,7) NULL,
    radio_metros INT UNSIGNED NOT NULL DEFAULT 250,
    activa TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_ceps_planta_codigo (codigo_planta),
    KEY idx_planta_zona (zona_id),
    CONSTRAINT fk_planta_zona FOREIGN KEY (zona_id) REFERENCES ceps_zonas(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_puestos (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    codigo_sufijo VARCHAR(16) NOT NULL,
    nombre VARCHAR(100) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_ceps_puesto_sufijo (codigo_sufijo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_empleados (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    numero_empleado VARCHAR(40) NOT NULL,
    folio_rh VARCHAR(40) NULL,
    nombre_completo VARCHAR(160) NOT NULL,
    puesto_id BIGINT UNSIGNED NULL,
    planta_base_id BIGINT UNSIGNED NULL,
    qr_token VARCHAR(80) NOT NULL,
    rol ENUM('GUARDIA','SUPERVISOR','RH_ALMACEN','ADMIN') NOT NULL DEFAULT 'GUARDIA',
    activo TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_emp_numero (numero_empleado),
    UNIQUE KEY uq_emp_qr (qr_token),
    KEY idx_emp_planta (planta_base_id),
    CONSTRAINT fk_emp_puesto FOREIGN KEY (puesto_id) REFERENCES ceps_puestos(id) ON DELETE SET NULL,
    CONSTRAINT fk_emp_planta FOREIGN KEY (planta_base_id) REFERENCES ceps_plantas(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_cat_incidencias (
    codigo VARCHAR(16) NOT NULL,
    nombre VARCHAR(100) NOT NULL,
    descuenta_jornada TINYINT(1) NOT NULL DEFAULT 0,
    es_tiempo_extra TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY (codigo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_dias_festivos (
    fecha DATE NOT NULL,
    descripcion VARCHAR(140) NOT NULL,
    es_lft TINYINT(1) NOT NULL DEFAULT 1,
    PRIMARY KEY (fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_checadas (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    empleado_id BIGINT UNSIGNED NULL,
    es_cubre_descanso TINYINT(1) NOT NULL DEFAULT 0,
    nombre_externo VARCHAR(160) NULL,
    planta_base_id BIGINT UNSIGNED NULL,
    planta_cubierta_id BIGINT UNSIGNED NOT NULL,
    tipo_evento ENUM('ENTRADA','SALIDA','SALIDA_PERMISO','ENTRADA_PERMISO') NOT NULL,
    turno ENUM('MATUTINO','NOCTURNO') NOT NULL DEFAULT 'MATUTINO',
    fecha_operativa DATE NOT NULL,
    hora_registro DATETIME NOT NULL,
    metodo_escaneo ENUM('QR','BARRAS','MANUAL') NOT NULL DEFAULT 'QR',
    latitud DECIMAL(10,7) NULL,
    longitud DECIMAL(10,7) NULL,
    selfie_path VARCHAR(255) NULL,
    codigo_desglose VARCHAR(60) NULL,
    incidencia_codigo VARCHAR(16) NULL,
    es_festivo_lft TINYINT(1) NOT NULL DEFAULT 0,
    permiso_minutos INT UNSIGNED NOT NULL DEFAULT 0,
    horas_laboradas_min INT UNSIGNED NOT NULL DEFAULT 0,
    notas VARCHAR(255) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_chec_fecha (fecha_operativa),
    KEY idx_chec_emp (empleado_id),
    KEY idx_chec_planta_cub (planta_cubierta_id),
    CONSTRAINT fk_chec_emp FOREIGN KEY (empleado_id) REFERENCES ceps_empleados(id) ON DELETE SET NULL,
    CONSTRAINT fk_chec_pbase FOREIGN KEY (planta_base_id) REFERENCES ceps_plantas(id) ON DELETE SET NULL,
    CONSTRAINT fk_chec_pcub FOREIGN KEY (planta_cubierta_id) REFERENCES ceps_plantas(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_rondines_circuitos (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    planta_id BIGINT UNSIGNED NOT NULL,
    nombre VARCHAR(140) NOT NULL,
    total_checkpoints INT UNSIGNED NOT NULL DEFAULT 30,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_rc_planta (planta_id),
    CONSTRAINT fk_rc_planta FOREIGN KEY (planta_id) REFERENCES ceps_plantas(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_rondines_checkpoints (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    circuito_id BIGINT UNSIGNED NOT NULL,
    orden INT UNSIGNED NOT NULL,
    codigo_qr_nfc VARCHAR(80) NOT NULL,
    nombre_punto VARCHAR(140) NOT NULL,
    tolerancia_min INT UNSIGNED NOT NULL DEFAULT 15,
    PRIMARY KEY (id),
    UNIQUE KEY uq_rchk_orden (circuito_id, orden),
    CONSTRAINT fk_rchk_circ FOREIGN KEY (circuito_id) REFERENCES ceps_rondines_circuitos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_rondines_recorridos (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    circuito_id BIGINT UNSIGNED NOT NULL,
    empleado_id BIGINT UNSIGNED NULL,
    supervisor_nombre VARCHAR(140) NULL,
    fecha_inicio DATETIME NOT NULL,
    fecha_fin DATETIME NULL,
    semaforo ENUM('VERDE','ROJO','EN_CURSO') NOT NULL DEFAULT 'EN_CURSO',
    puntos_completados INT UNSIGNED NOT NULL DEFAULT 0,
    puntos_totales INT UNSIGNED NOT NULL DEFAULT 0,
    duracion_minutos INT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    KEY idx_rrec_circ (circuito_id),
    CONSTRAINT fk_rrec_circ FOREIGN KEY (circuito_id) REFERENCES ceps_rondines_circuitos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_rondines_lecturas (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    recorrido_id BIGINT UNSIGNED NOT NULL,
    checkpoint_id BIGINT UNSIGNED NOT NULL,
    leido_en DATETIME NOT NULL,
    metodo ENUM('QR','NFC') NOT NULL DEFAULT 'QR',
    latitud DECIMAL(10,7) NULL,
    longitud DECIMAL(10,7) NULL,
    PRIMARY KEY (id),
    KEY idx_rlec_rec (recorrido_id),
    CONSTRAINT fk_rlec_rec FOREIGN KEY (recorrido_id) REFERENCES ceps_rondines_recorridos(id) ON DELETE CASCADE,
    CONSTRAINT fk_rlec_chk FOREIGN KEY (checkpoint_id) REFERENCES ceps_rondines_checkpoints(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_uniformes_catalogo (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    sku VARCHAR(50) NOT NULL,
    nombre VARCHAR(140) NOT NULL,
    categoria VARCHAR(60) NOT NULL,
    talla VARCHAR(20) NOT NULL,
    stock_actual INT NOT NULL DEFAULT 0,
    stock_minimo INT NOT NULL DEFAULT 5,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_unif_sku (sku)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ceps_uniformes_movimientos (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    uniforme_id BIGINT UNSIGNED NOT NULL,
    tipo ENUM('ENTRADA_PROVEEDOR','SALIDA_GUARDIA','AJUSTE') NOT NULL,
    cantidad INT NOT NULL,
    empleado_id BIGINT UNSIGNED NULL,
    guardia_nombre VARCHAR(150) NULL,
    proveedor VARCHAR(150) NULL,
    referencia VARCHAR(120) NULL,
    autorizado_por VARCHAR(140) NULL,
    firma_digital_hash VARCHAR(128) NULL,
    estatus ENUM('PENDIENTE_FIRMA','AUTORIZADO','RECHAZADO') NOT NULL DEFAULT 'PENDIENTE_FIRMA',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_umov_unif (uniforme_id),
    CONSTRAINT fk_umov_unif FOREIGN KEY (uniforme_id) REFERENCES ceps_uniformes_catalogo(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
