<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;
use PDO;

class ConsignaController
{
    private const ROLES_CONSIGNA = [
        'Nóminas y Cumplimiento STPS',
        'Solo Lectura',
        'Administrador',
    ];

    public static function ensureSchema(): void
    {
        $pdo = Database::conn();
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS ceps_equipos_consigna (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                serie_imei VARCHAR(80) NOT NULL,
                marca_modelo VARCHAR(120) NOT NULL,
                numero_linea VARCHAR(40) NULL,
                planta_id BIGINT UNSIGNED NULL,
                referencia_factura VARCHAR(80) NULL,
                device_token VARCHAR(96) NOT NULL,
                estatus ENUM('Activo','Mantenimiento','Baja') NOT NULL DEFAULT 'Activo',
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_consigna_serie (serie_imei),
                UNIQUE KEY uq_consigna_token (device_token),
                CONSTRAINT fk_consigna_planta FOREIGN KEY (planta_id) REFERENCES ceps_plantas(id) ON DELETE SET NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ");
        try {
            $colSolo = $pdo->query("SHOW COLUMNS FROM ceps_equipos_consigna LIKE 'solo_qr'")->fetch();
            if (!$colSolo) {
                $pdo->exec("ALTER TABLE ceps_equipos_consigna ADD COLUMN solo_qr TINYINT(1) NOT NULL DEFAULT 0 AFTER estatus");
            }
        } catch (\Throwable $e) {
        }
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS ceps_manifiestos_lft (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                empleado_id BIGINT UNSIGNED NOT NULL,
                equipo_id BIGINT UNSIGNED NULL,
                equipo_serie VARCHAR(80) NULL,
                planta_id BIGINT UNSIGNED NULL,
                latitud DECIMAL(10,7) NULL,
                longitud DECIMAL(10,7) NULL,
                firma_base64 MEDIUMTEXT NOT NULL,
                hash_integridad VARCHAR(64) NOT NULL,
                firmado_at DATETIME NOT NULL,
                PRIMARY KEY (id),
                UNIQUE KEY uq_manifiesto_emp (empleado_id),
                CONSTRAINT fk_manif_emp FOREIGN KEY (empleado_id) REFERENCES ceps_empleados(id) ON DELETE CASCADE,
                CONSTRAINT fk_manif_eq FOREIGN KEY (equipo_id) REFERENCES ceps_equipos_consigna(id) ON DELETE SET NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ");
    }

    private static function requireConsignaAccess(array $actor): void
    {
        if (!in_array($actor['perfil'] ?? '', self::ROLES_CONSIGNA, true)) {
            http_response_code(403);
            echo json_encode(['status' => 'error', 'message' => 'Acceso restringido a Administrador o Nóminas y Cumplimiento STPS.'], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }


    public static function verificarDispositivo(array $actor): array
    {
        self::ensureSchema();
        $token = trim((string) ($_GET['token'] ?? ''));
        if ($token === '') {
            return ['status' => 'ok', 'autorizado' => false, 'equipo' => null];
        }
        $pdo = Database::conn();
        $st = $pdo->prepare("
            SELECT eq.id, eq.serie_imei, eq.marca_modelo, eq.planta_id, eq.estatus, COALESCE(eq.solo_qr, 0) AS solo_qr,
                   p.nombre AS planta_nombre, p.codigo_planta
            FROM ceps_equipos_consigna eq
            LEFT JOIN ceps_plantas p ON p.id = eq.planta_id
            WHERE eq.device_token = ?
            LIMIT 1
        ");
        $st->execute([$token]);
        $eq = $st->fetch(PDO::FETCH_ASSOC);
        if (!$eq) {
            return ['status' => 'ok', 'autorizado' => false, 'equipo' => null];
        }
        $autorizado = ($eq['estatus'] === 'Activo' && !empty($eq['planta_id']));
        return ['status' => 'ok', 'autorizado' => $autorizado, 'equipo' => $eq];
    }

    public static function indexEquipos(array $actor): array
    {
        self::requireConsignaAccess($actor);
        self::ensureSchema();
        $pdo = Database::conn();
        $rows = $pdo->query("
            SELECT eq.*, p.nombre AS planta_nombre, p.codigo_planta
            FROM ceps_equipos_consigna eq
            LEFT JOIN ceps_plantas p ON p.id = eq.planta_id
            ORDER BY eq.id DESC
        ")->fetchAll(PDO::FETCH_ASSOC);
        return ['status' => 'ok', 'data' => $rows];
    }

    public static function createEquipo(array $actor): array
    {
        self::requireConsignaAccess($actor);
        self::ensureSchema();
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $serie = trim((string) ($raw['serie_imei'] ?? ''));
        $marca = trim((string) ($raw['marca_modelo'] ?? ''));
        $linea = trim((string) ($raw['numero_linea'] ?? '')) ?: null;
        $plantaId = !empty($raw['planta_id']) ? (int) $raw['planta_id'] : null;
        $factura = trim((string) ($raw['referencia_factura'] ?? '')) ?: null;
        $estatus = in_array($raw['estatus'] ?? 'Activo', ['Activo', 'Mantenimiento', 'Baja'], true) ? $raw['estatus'] : 'Activo';
        $soloQr = !empty($raw['solo_qr']) ? 1 : 0;

        if ($serie === '' || $marca === '') {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Número de Serie / IMEI y Marca y Modelo son obligatorios.'];
        }

        $pdo = Database::conn();
        $dup = $pdo->prepare("SELECT id FROM ceps_equipos_consigna WHERE serie_imei = ?");
        $dup->execute([$serie]);
        if ($dup->fetchColumn()) {
            http_response_code(409);
            return ['status' => 'error', 'message' => "El equipo '{$serie}' ya está registrado."];
        }

        $token = 'CEPS-DEV-' . strtoupper(bin2hex(random_bytes(8)));
        $stmt = $pdo->prepare("INSERT INTO ceps_equipos_consigna (serie_imei, marca_modelo, numero_linea, planta_id, referencia_factura, device_token, estatus, solo_qr) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$serie, $marca, $linea, $plantaId, $factura, $token, $estatus, $soloQr]);

        return ['status' => 'ok', 'id' => (int) $pdo->lastInsertId(), 'device_token' => $token];
    }

    public static function updateEquipo(array $actor, int $id): array
    {
        self::requireConsignaAccess($actor);
        self::ensureSchema();
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $pdo = Database::conn();
        $curStmt = $pdo->prepare("SELECT * FROM ceps_equipos_consigna WHERE id = ?");
        $curStmt->execute([$id]);
        $cur = $curStmt->fetch(PDO::FETCH_ASSOC);
        if (!$cur) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Equipo no encontrado.'];
        }

        $serie = isset($raw['serie_imei']) && trim((string) $raw['serie_imei']) !== '' ? trim((string) $raw['serie_imei']) : $cur['serie_imei'];
        $marca = isset($raw['marca_modelo']) && trim((string) $raw['marca_modelo']) !== '' ? trim((string) $raw['marca_modelo']) : $cur['marca_modelo'];
        $linea = array_key_exists('numero_linea', $raw) ? (trim((string) $raw['numero_linea']) ?: null) : $cur['numero_linea'];
        $plantaId = array_key_exists('planta_id', $raw) ? (!empty($raw['planta_id']) ? (int) $raw['planta_id'] : null) : $cur['planta_id'];
        $factura = array_key_exists('referencia_factura', $raw) ? (trim((string) $raw['referencia_factura']) ?: null) : $cur['referencia_factura'];
        $estatus = isset($raw['estatus']) && in_array($raw['estatus'], ['Activo', 'Mantenimiento', 'Baja'], true) ? $raw['estatus'] : $cur['estatus'];
        $soloQr = array_key_exists('solo_qr', $raw) ? (!empty($raw['solo_qr']) ? 1 : 0) : (int) ($cur['solo_qr'] ?? 0);

        $pdo->prepare("UPDATE ceps_equipos_consigna SET serie_imei = ?, marca_modelo = ?, numero_linea = ?, planta_id = ?, referencia_factura = ?, estatus = ?, solo_qr = ? WHERE id = ?")
            ->execute([$serie, $marca, $linea, $plantaId, $factura, $estatus, $soloQr, $id]);

        return ['status' => 'ok'];
    }

    public static function indexManifiestos(array $actor): array
    {
        self::requireConsignaAccess($actor);
        self::ensureSchema();
        $pdo = Database::conn();
        $rows = $pdo->query("
            SELECT m.*, e.numero_empleado, e.nombre_completo AS guardia_nombre,
                   p.nombre AS planta_nombre, p.codigo_planta,
                   eq.marca_modelo AS equipo_marca_modelo
            FROM ceps_manifiestos_lft m
            INNER JOIN ceps_empleados e ON e.id = m.empleado_id
            LEFT JOIN ceps_plantas p ON p.id = m.planta_id
            LEFT JOIN ceps_equipos_consigna eq ON eq.id = m.equipo_id
            ORDER BY m.firmado_at DESC
        ")->fetchAll(PDO::FETCH_ASSOC);
        return ['status' => 'ok', 'data' => $rows];
    }

    public static function firmarManifiesto(): array
    {
        self::ensureSchema();
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $empId = (int) ($raw['empleado_id'] ?? 0);
        $firma = trim((string) ($raw['firma_base64'] ?? ''));
        $plantaId = !empty($raw['planta_id']) ? (int) $raw['planta_id'] : null;
        $devToken = trim((string) ($raw['device_token'] ?? ''));
        $lat = isset($raw['latitud']) && $raw['latitud'] !== '' ? (float) $raw['latitud'] : null;
        $lng = isset($raw['longitud']) && $raw['longitud'] !== '' ? (float) $raw['longitud'] : null;

        if ($empId <= 0 || !str_starts_with($firma, 'data:image/')) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Se requiere el guardia y su firma autógrafa digital.'];
        }

        $pdo = Database::conn();
        $equipoId = null;
        $equipoSerie = 'DISPOSITIVO-NO-VINCULADO';
        if ($devToken !== '') {
            $eqStmt = $pdo->prepare("SELECT id, serie_imei FROM ceps_equipos_consigna WHERE device_token = ? LIMIT 1");
            $eqStmt->execute([$devToken]);
            $eq = $eqStmt->fetch(PDO::FETCH_ASSOC);
            if ($eq) {
                $equipoId = (int) $eq['id'];
                $equipoSerie = (string) $eq['serie_imei'];
            }
        }

        $ahora = date('Y-m-d H:i:s');
        $hash = hash('sha256', "{$empId}|{$equipoSerie}|{$plantaId}|{$ahora}|" . substr($firma, 0, 128));

        $stmt = $pdo->prepare("
            INSERT INTO ceps_manifiestos_lft (empleado_id, equipo_id, equipo_serie, planta_id, latitud, longitud, firma_base64, hash_integridad, firmado_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE equipo_id = VALUES(equipo_id), equipo_serie = VALUES(equipo_serie), planta_id = VALUES(planta_id), latitud = VALUES(latitud), longitud = VALUES(longitud), firma_base64 = VALUES(firma_base64), hash_integridad = VALUES(hash_integridad), firmado_at = VALUES(firmado_at)
        ");
        $stmt->execute([$empId, $equipoId, $equipoSerie, $plantaId, $lat, $lng, $firma, $hash, $ahora]);

        return [
            'status'          => 'ok',
            'empleado_id'     => $empId,
            'equipo_serie'    => $equipoSerie,
            'hash_integridad' => $hash,
            'firmado_at'      => $ahora,
        ];
    }
}
