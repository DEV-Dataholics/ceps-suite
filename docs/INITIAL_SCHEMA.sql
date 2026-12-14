-- ============================================================================
-- CEPS Suite de Seguridad Privada — Esquema DDL Relacional Inicial
-- Folio MAPA: MAPA-20261117-154902 | Cliente: CEPS
-- Arquitectura: MariaDB / MySQL / SQLite3 compatible
-- ============================================================================

-- 1. Catálogo de Plantas Industriales / Clientes
CREATE TABLE IF NOT EXISTS plantas (
    id VARCHAR(64) PRIMARY KEY,
    nombre VARCHAR(255) NOT NULL,
    cliente VARCHAR(255) NOT NULL,
    ubicacion_referencia TEXT,
    activo BOOLEAN DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Padrón de Guardias y Personal de Seguridad
CREATE TABLE IF NOT EXISTS guardias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    planta_asignada_id VARCHAR(64),
    nombre_completo VARCHAR(255) NOT NULL,
    numero_empleado VARCHAR(64) UNIQUE,
    codigo_credencial_qr VARCHAR(128) UNIQUE,
    es_cubre_descanso BOOLEAN DEFAULT 0,
    activo BOOLEAN DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (planta_asignada_id) REFERENCES plantas(id) ON DELETE SET NULL
);

-- 3. Módulo 1: Registros de Asistencia Móvil (Checador con Selfie y GPS)
CREATE TABLE IF NOT EXISTS asistencias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guardia_id INTEGER NOT NULL,
    planta_id VARCHAR(64) NOT NULL,
    tipo_evento VARCHAR(32) NOT NULL, -- 'ENTRADA', 'SALIDA'
    timestamp_registro TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    latitud DECIMAL(10, 8),
    longitud DECIMAL(11, 8),
    foto_selfie_url VARCHAR(512),
    metodo_escaneo VARCHAR(32) DEFAULT 'QR', -- 'QR', 'BARRAS', 'MANUAL_EXCEPCION'
    es_cobertura_cubre_descanso BOOLEAN DEFAULT 0,
    FOREIGN KEY (guardia_id) REFERENCES guardias(id) ON DELETE CASCADE,
    FOREIGN KEY (planta_id) REFERENCES plantas(id) ON DELETE CASCADE
);

-- 4. Módulo 2: Checkpoints y Puntos de Patrullaje de Rondines
CREATE TABLE IF NOT EXISTS checkpoints_rondin (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    planta_id VARCHAR(64) NOT NULL,
    codigo_tag VARCHAR(128) NOT NULL,
    nombre_punto VARCHAR(255) NOT NULL,
    orden_secuencia INTEGER DEFAULT 1,
    tolerancia_minutos INTEGER DEFAULT 15,
    activo BOOLEAN DEFAULT 1,
    FOREIGN KEY (planta_id) REFERENCES plantas(id) ON DELETE CASCADE
);

-- 5. Módulo 2: Registros de Rondines y Semáforo Visual
CREATE TABLE IF NOT EXISTS registros_rondin (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    checkpoint_id INTEGER NOT NULL,
    guardia_id INTEGER NOT NULL,
    timestamp_escaneo TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    tiempo_recorrido_segundos INTEGER,
    estatus_semaforo VARCHAR(16) DEFAULT 'VERDE', -- 'VERDE', 'ROJO', 'RETARDO'
    observaciones TEXT,
    FOREIGN KEY (checkpoint_id) REFERENCES checkpoints_rondin(id) ON DELETE CASCADE,
    FOREIGN KEY (guardia_id) REFERENCES guardias(id) ON DELETE CASCADE
);

-- 6. Módulo 3: Catálogo de Uniformes y Prendas
CREATE TABLE IF NOT EXISTS prendas_catalogo (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre_prenda VARCHAR(255) NOT NULL,
    tipo VARCHAR(64) NOT NULL, -- 'CAMISOLA', 'PANTALON', 'BOTAS', 'FORNITURA', 'CHAMARRA'
    talla VARCHAR(32) NOT NULL,
    stock_actual INTEGER DEFAULT 0,
    stock_minimo INTEGER DEFAULT 5,
    costo_unitario DECIMAL(10, 2) DEFAULT 0.00
);

-- 7. Módulo 3: Kardex Individual de Dotación de Uniformes
CREATE TABLE IF NOT EXISTS kardex_uniformes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guardia_id INTEGER NOT NULL,
    prenda_id INTEGER NOT NULL,
    tipo_movimiento VARCHAR(32) NOT NULL, -- 'ENTREGA_INICIAL', 'REPOSICION', 'DEVOLUCION_BAJA'
    cantidad INTEGER NOT NULL,
    fecha_movimiento TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    autorizado_por VARCHAR(255) NOT NULL,
    firma_acuse_url VARCHAR(512),
    notas TEXT,
    FOREIGN KEY (guardia_id) REFERENCES guardias(id) ON DELETE CASCADE,
    FOREIGN KEY (prenda_id) REFERENCES prendas_catalogo(id) ON DELETE CASCADE
);

-- Seed Data Inicial
INSERT OR IGNORE INTO plantas (id, nombre, cliente, ubicacion_referencia) VALUES
    ('planta-brp', 'Planta BRP Juárez', 'BRP', 'Parque Industrial Bermúdez'),
    ('planta-lear', 'Planta Lear Eléctricos', 'Lear Corporation', 'Av. Ejército Nacional');
