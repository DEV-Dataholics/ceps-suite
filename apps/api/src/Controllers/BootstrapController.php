<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;
use PDO;

class BootstrapController
{
    public static function ensureMod01Schema(PDO $pdo): void
    {
        try {
            $col = $pdo->query("SHOW COLUMNS FROM ceps_plantas LIKE 'requiere_evidencia_foto'")->fetch();
            if (! $col) {
                $pdo->exec("ALTER TABLE ceps_plantas ADD COLUMN requiere_evidencia_foto TINYINT(1) NOT NULL DEFAULT 0 AFTER activa");
            }
        } catch (\Throwable $e) {
        }

        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS ceps_equipos_consigna (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    device_token VARCHAR(120) NOT NULL,
                    nombre_equipo VARCHAR(120) NOT NULL,
                    planta_id BIGINT UNSIGNED NOT NULL,
                    activo TINYINT(1) NOT NULL DEFAULT 1,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uq_consigna_token (device_token),
                    KEY idx_consigna_planta (planta_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");
        } catch (\Throwable $e) {
        }

        try {
            $colAct = $pdo->query("SHOW COLUMNS FROM ceps_equipos_consigna LIKE 'activo'")->fetch();
            if (! $colAct) {
                $pdo->exec("ALTER TABLE ceps_equipos_consigna ADD COLUMN activo TINYINT(1) NOT NULL DEFAULT 1");
            }
        } catch (\Throwable $e) {
        }

        try {
            $pdo->exec("ALTER TABLE ceps_checadas MODIFY COLUMN tipo_evento ENUM('ENTRADA','SALIDA','SALIDA_PERMISO','ENTRADA_PERMISO','COMIDA_30') NOT NULL");
        } catch (\Throwable $e) {
        }

        try {
            $pdo->exec("ALTER TABLE ceps_empleados MODIFY COLUMN estatus ENUM('Activo','Incapacidad','Suspendido','Baja') NOT NULL DEFAULT 'Activo'");
        } catch (\Throwable $e) {
        }

        // Homologacion oficial de catalogo de plantas y grupos de apoyo (Ticket #1080)
        try {
            $pdo->exec("UPDATE ceps_plantas SET zona_id = 1, codigo_planta = '32', nombre = 'DSV (SCHENKER)', codigo_matutino = '32', codigo_nocturno = '32.1', activa = 1 WHERE nombre LIKE '%SCHENKER%'");
            $chkDsv = $pdo->query("SELECT id FROM ceps_plantas WHERE nombre LIKE '%SCHENKER%' OR codigo_planta = '32' LIMIT 1")->fetchColumn();
            if (!$chkDsv) {
                $pdo->exec("INSERT IGNORE INTO ceps_plantas (zona_id, codigo_planta, nombre, codigo_matutino, codigo_nocturno, cruza_medianoche, activa) VALUES (1, '32', 'DSV (SCHENKER)', '32', '32.1', 0, 1)");
            }

            $chkAir = $pdo->query("SELECT id FROM ceps_plantas WHERE codigo_planta = '162.2' OR nombre = 'AIR DIST 2' LIMIT 1")->fetchColumn();
            if ($chkAir) {
                $pdo->prepare("UPDATE ceps_plantas SET zona_id = 3, codigo_planta = '162.2', nombre = 'AIR DIST 2', codigo_matutino = '162.2', codigo_nocturno = '162.3', activa = 1 WHERE id = ?")->execute([$chkAir]);
            } else {
                $pdo->exec("INSERT IGNORE INTO ceps_plantas (zona_id, codigo_planta, nombre, codigo_matutino, codigo_nocturno, cruza_medianoche, activa) VALUES (3, '162.2', 'AIR DIST 2', '162.2', '162.3', 0, 1)");
            }

            $catalogRows = [
                [1, '01', 'CEPS PASO DEL NORTE', '01', '01'],
                [1, '4', 'GPO APOYO ZONA 1', '4', '4.1'],
                [2, '4.2', 'GPO APOYO ZONA 2', '4.2', '4.3'],
                [3, '4.4', 'GPO APOYO ZONA 3', '4.4', '4.5'],
                [4, '4.6', 'GPO APOYO BRP', '4.6', '4.7'],
            ];
            foreach ($catalogRows as [$zId, $cod, $nom, $mat, $noc]) {
                $st = $pdo->prepare("SELECT id FROM ceps_plantas WHERE codigo_planta = ? OR nombre = ? LIMIT 1");
                $st->execute([$cod, $nom]);
                $eid = $st->fetchColumn();
                if ($eid) {
                    $pdo->prepare("UPDATE ceps_plantas SET zona_id = ?, codigo_planta = ?, nombre = ?, codigo_matutino = ?, codigo_nocturno = ?, activa = 1 WHERE id = ?")->execute([$zId, $cod, $nom, $mat, $noc, $eid]);
                } else {
                    $pdo->prepare("INSERT IGNORE INTO ceps_plantas (zona_id, codigo_planta, nombre, codigo_matutino, codigo_nocturno, cruza_medianoche, activa) VALUES (?, ?, ?, ?, ?, 0, 1)")->execute([$zId, $cod, $nom, $mat, $noc]);
                }
            }

            $pdo->exec("UPDATE ceps_plantas SET codigo_matutino = COALESCE(NULLIF(codigo_matutino,''), '149.4'), codigo_nocturno = '149.4', activa = 1 WHERE codigo_planta = '149.4' OR nombre LIKE '%ODM COMARCA%'");
            $pdo->exec("UPDATE ceps_plantas SET codigo_matutino = COALESCE(NULLIF(codigo_matutino,''), '149.5'), codigo_nocturno = '149.5', activa = 1 WHERE codigo_planta = '149.5' OR nombre LIKE '%ODM CENTRO%'");
        } catch (\Throwable $e) {
        }

    }

    public static function health(): array
    {
        $pdo = Database::conn();
        self::ensureMod01Schema($pdo);
        $plantas = (int) $pdo->query('SELECT COUNT(*) FROM ceps_plantas')->fetchColumn();
        $incidencias = (int) $pdo->query('SELECT COUNT(*) FROM ceps_cat_incidencias')->fetchColumn();
        return [
            'status'      => 'ok',
            'service'     => 'ceps-suite-api',
            'plantas'     => $plantas,
            'incidencias' => $incidencias,
        ];
    }

    public static function catalogos(): array
    {
        $pdo = Database::conn();
        self::ensureMod01Schema($pdo);
        $zonas = $pdo->query('SELECT * FROM ceps_zonas ORDER BY id')->fetchAll();
        $plantas = $pdo->query('SELECT p.*, z.codigo AS zona_codigo, z.nombre AS zona_nombre FROM ceps_plantas p JOIN ceps_zonas z ON z.id = p.zona_id WHERE p.activa = 1 ORDER BY p.id')->fetchAll();
        $puestos = $pdo->query('SELECT * FROM ceps_puestos ORDER BY id')->fetchAll();
        $empleados = $pdo->query('SELECT e.*, p.codigo_sufijo, p.nombre AS puesto_nombre, pl.codigo_planta, pl.nombre AS planta_nombre FROM ceps_empleados e LEFT JOIN ceps_puestos p ON p.id = e.puesto_id LEFT JOIN ceps_plantas pl ON pl.id = e.planta_base_id WHERE e.activo = 1 ORDER BY e.nombre_completo')->fetchAll();
        $incidencias = $pdo->query('SELECT * FROM ceps_cat_incidencias ORDER BY codigo')->fetchAll();
        $festivos = $pdo->query('SELECT * FROM ceps_dias_festivos ORDER BY fecha')->fetchAll();
        $consigna = $pdo->query('SELECT ec.*, p.codigo_planta, p.nombre AS planta_nombre FROM ceps_equipos_consigna ec JOIN ceps_plantas p ON p.id = ec.planta_id WHERE ec.activo = 1 ORDER BY ec.id DESC')->fetchAll();

        return [
            'status'           => 'ok',
            'zonas'            => $zonas,
            'plantas'          => $plantas,
            'puestos'          => $puestos,
            'empleados'        => $empleados,
            'incidencias'      => $incidencias,
            'festivos'         => $festivos,
            'equipos_consigna' => $consigna,
        ];
    }

    public static function togglePlantaEvidencia(): array
    {
        $pdo = Database::conn();
        self::ensureMod01Schema($pdo);
        $raw = json_decode(file_get_contents('php://input') ?: '[]', true);
        $plantaId = (int) ($raw['planta_id'] ?? 0);
        $requiere = ! empty($raw['requiere_evidencia_foto']) ? 1 : 0;
        if ($plantaId <= 0) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'planta_id invalido.'];
        }
        $stmt = $pdo->prepare('UPDATE ceps_plantas SET requiere_evidencia_foto = ? WHERE id = ?');
        $stmt->execute([$requiere, $plantaId]);
        return ['status' => 'ok', 'planta_id' => $plantaId, 'requiere_evidencia_foto' => $requiere];
    }

    public static function guardarEquipoConsigna(): array
    {
        $pdo = Database::conn();
        self::ensureMod01Schema($pdo);
        $raw = json_decode(file_get_contents('php://input') ?: '[]', true);
        $token = trim((string) ($raw['device_token'] ?? ''));
        $plantaId = (int) ($raw['planta_id'] ?? 0);
        $nombre = trim((string) ($raw['nombre_equipo'] ?? 'Caseta Movil'));
        $activo = array_key_exists('activo', $raw) ? (! empty($raw['activo']) ? 1 : 0) : 1;

        if ($token === '' || $plantaId <= 0) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'device_token y planta_id son requeridos.'];
        }

        $stmt = $pdo->prepare("
            INSERT INTO ceps_equipos_consigna (device_token, nombre_equipo, planta_id, activo)
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE nombre_equipo = VALUES(nombre_equipo), planta_id = VALUES(planta_id), activo = VALUES(activo)
        ");
        $stmt->execute([$token, $nombre, $plantaId, $activo]);
        return ['status' => 'ok', 'device_token' => $token, 'planta_id' => $plantaId, 'activo' => $activo];
    }
}
