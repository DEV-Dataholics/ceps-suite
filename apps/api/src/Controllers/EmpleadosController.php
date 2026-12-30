<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;
use PDO;

class EmpleadosController
{
    private const ROLES_PERSONAL = [
        'Recursos Humanos',
        'Nóminas y Cumplimiento STPS',
        'Solo Lectura',
        'Administrador',
    ];

    public static function ensureSchema(): void
    {
        $pdo = Database::conn();
        $cols = $pdo->query("SHOW COLUMNS FROM ceps_empleados")->fetchAll(PDO::FETCH_COLUMN);
        if (!in_array('turno', $cols, true)) {
            $pdo->exec("ALTER TABLE ceps_empleados ADD COLUMN turno ENUM('MATUTINO','NOCTURNO','MIXTO') NOT NULL DEFAULT 'MATUTINO' AFTER qr_token");
        }
        try {
            $pdo->exec("ALTER TABLE ceps_empleados MODIFY COLUMN estatus ENUM('Activo','Incapacidad','Suspendido','Baja') NOT NULL DEFAULT 'Activo'");
        } catch (\Throwable $e) {
        }
        if (!in_array('estatus', $cols, true)) {
            $pdo->exec("ALTER TABLE ceps_empleados ADD COLUMN estatus ENUM('Activo','Incapacidad','Suspendido','Baja') NOT NULL DEFAULT 'Activo' AFTER rol");
        }
        // Retirar los 4 empleados ficticios iniciales
        $pdo->exec("DELETE FROM ceps_empleados WHERE numero_empleado IN ('EMP-1001','EMP-1002','EMP-1003','EMP-1004')");
    }

    private static function requirePersonalAccess(array $actor): void
    {
        if (!in_array($actor['perfil'] ?? '', self::ROLES_PERSONAL, true)) {
            http_response_code(403);
            echo json_encode(['status' => 'error', 'message' => 'Acceso restringido a Recursos Humanos, Nóminas o Administrador.'], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    private static function normText(string $s): string
    {
        $s = mb_strtoupper(trim($s), 'UTF-8');
        $map = ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U', 'Ñ' => 'N'];
        $s = strtr($s, $map);
        return preg_replace('/\s+/', ' ', $s) ?? $s;
    }

    public static function index(array $actor): array
    {
        self::requirePersonalAccess($actor);
        self::ensureSchema();
        $pdo = Database::conn();
        $rows = $pdo->query("
            SELECT e.id, e.numero_empleado, e.folio_rh, e.nombre_completo, e.puesto_id, e.planta_base_id,
                   e.qr_token, e.turno, e.estatus, e.activo, e.created_at,
                   p.codigo_sufijo, p.nombre AS puesto_nombre,
                   pl.codigo_planta, pl.nombre AS planta_nombre
            FROM ceps_empleados e
            LEFT JOIN ceps_puestos p ON p.id = e.puesto_id
            LEFT JOIN ceps_plantas pl ON pl.id = e.planta_base_id
            ORDER BY e.nombre_completo ASC
        ")->fetchAll(PDO::FETCH_ASSOC);
        return ['status' => 'ok', 'data' => $rows];
    }

    public static function create(array $actor): array
    {
        self::requirePersonalAccess($actor);
        self::ensureSchema();
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];

        $numEmp = trim((string) ($raw['numero_empleado'] ?? ''));
        $folioRh = trim((string) ($raw['folio_rh'] ?? ''));
        $nombre = trim((string) ($raw['nombre_completo'] ?? ''));
        $plantaId = !empty($raw['planta_base_id']) ? (int) $raw['planta_base_id'] : null;
        $puestoId = !empty($raw['puesto_id']) ? (int) $raw['puesto_id'] : null;
        $turno = strtoupper(trim((string) ($raw['turno'] ?? 'MATUTINO')));
        if (!in_array($turno, ['MATUTINO', 'NOCTURNO', 'MIXTO'], true)) {
            $turno = 'MATUTINO';
        }
        $estatus = trim((string) ($raw['estatus'] ?? 'Activo'));
        if (!in_array($estatus, ['Activo', 'Incapacidad', 'Suspendido', 'Baja'], true)) {
            $estatus = 'Activo';
        }
        $activo = $estatus === 'Activo' ? 1 : 0;

        if ($nombre === '' || ($numEmp === '' && $folioRh === '')) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Nombre completo y No. Empleado o Folio RH son obligatorios.'];
        }
        if ($numEmp === '') {
            $numEmp = 'RH-' . strtoupper(preg_replace('/[^A-Za-z0-9\-]/', '', $folioRh));
        }

        $pdo = Database::conn();
        $dup = $pdo->prepare("SELECT id FROM ceps_empleados WHERE numero_empleado = ?");
        $dup->execute([$numEmp]);
        if ($dup->fetchColumn()) {
            http_response_code(409);
            return ['status' => 'error', 'message' => "Ya existe un empleado con el No. '{$numEmp}'."];
        }

        $qrToken = 'CEPS-QR-' . strtoupper(bin2hex(random_bytes(5)));
        $stmt = $pdo->prepare("
            INSERT INTO ceps_empleados (numero_empleado, folio_rh, nombre_completo, puesto_id, planta_base_id, qr_token, turno, rol, estatus, activo)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'GUARDIA', ?, ?)
        ");
        $stmt->execute([
            $numEmp,
            $folioRh !== '' ? $folioRh : null,
            $nombre,
            $puestoId,
            $plantaId,
            $qrToken,
            $turno,
            $estatus,
            $activo,
        ]);

        return ['status' => 'ok', 'id' => (int) $pdo->lastInsertId(), 'qr_token' => $qrToken];
    }

    public static function update(array $actor, int $id): array
    {
        self::requirePersonalAccess($actor);
        self::ensureSchema();
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $pdo = Database::conn();

        $curStmt = $pdo->prepare("SELECT * FROM ceps_empleados WHERE id = ?");
        $curStmt->execute([$id]);
        $cur = $curStmt->fetch(PDO::FETCH_ASSOC);
        if (!$cur) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Empleado no encontrado.'];
        }

        $numEmp = isset($raw['numero_empleado']) && trim((string) $raw['numero_empleado']) !== '' ? trim((string) $raw['numero_empleado']) : $cur['numero_empleado'];
        $folioRh = array_key_exists('folio_rh', $raw) ? (trim((string) $raw['folio_rh']) !== '' ? trim((string) $raw['folio_rh']) : null) : $cur['folio_rh'];
        $nombre = isset($raw['nombre_completo']) && trim((string) $raw['nombre_completo']) !== '' ? trim((string) $raw['nombre_completo']) : $cur['nombre_completo'];
        $plantaId = array_key_exists('planta_base_id', $raw) ? (!empty($raw['planta_base_id']) ? (int) $raw['planta_base_id'] : null) : $cur['planta_base_id'];
        $puestoId = array_key_exists('puesto_id', $raw) ? (!empty($raw['puesto_id']) ? (int) $raw['puesto_id'] : null) : $cur['puesto_id'];
        $turno = isset($raw['turno']) ? strtoupper(trim((string) $raw['turno'])) : $cur['turno'];
        if (!in_array($turno, ['MATUTINO', 'NOCTURNO', 'MIXTO'], true)) {
            $turno = $cur['turno'];
        }
        $estatus = isset($raw['estatus']) ? trim((string) $raw['estatus']) : $cur['estatus'];
        if (!in_array($estatus, ['Activo', 'Incapacidad', 'Suspendido', 'Baja'], true)) {
            $estatus = $cur['estatus'];
        }
        $activo = $estatus === 'Activo' ? 1 : 0;

        if ($numEmp !== '') {
            $dup = $pdo->prepare("SELECT id FROM ceps_empleados WHERE numero_empleado = ? AND id != ?");
            $dup->execute([$numEmp, $id]);
            if ($dup->fetchColumn()) {
                http_response_code(409);
                return ['status' => 'error', 'message' => "Ya existe otro trabajador con el No. Empleado '{$numEmp}'."];
            }
        }

        $pdo->prepare("
            UPDATE ceps_empleados
            SET numero_empleado = ?, folio_rh = ?, nombre_completo = ?, puesto_id = ?, planta_base_id = ?, turno = ?, estatus = ?, activo = ?
            WHERE id = ?
        ")->execute([$numEmp, $folioRh, $nombre, $puestoId, $plantaId, $turno, $estatus, $activo, $id]);

        return ['status' => 'ok'];
    }

    public static function importar(array $actor): array
    {
        self::requirePersonalAccess($actor);
        self::ensureSchema();
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $rows = $raw['rows'] ?? [];
        if (!is_array($rows) || count($rows) === 0) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'No se recibieron filas válidas para importar.'];
        }

        $pdo = Database::conn();
        $plantasMap = [];
        $addCodeKeys = static function (array &$map, string $rawCode, int $id): void {
            $k = self::normText($rawCode);
            if ($k !== '') {
                $map[$k] = $id;
                $stripped = ltrim($k, '0');
                if ($stripped === '' || str_starts_with($stripped, '.')) {
                    $stripped = '0' . $stripped;
                }
                $map[$stripped] = $id;
            }
        };
        foreach ($pdo->query("SELECT id, codigo_planta, nombre, codigo_matutino, codigo_nocturno FROM ceps_plantas")->fetchAll() as $p) {
            $pid = (int) $p['id'];
            $plantasMap[self::normText((string) $p['nombre'])] = $pid;
            $addCodeKeys($plantasMap, (string) $p['codigo_planta'], $pid);
            if (!empty($p['codigo_matutino'])) {
                $addCodeKeys($plantasMap, (string) $p['codigo_matutino'], $pid);
            }
            if (!empty($p['codigo_nocturno'])) {
                $addCodeKeys($plantasMap, (string) $p['codigo_nocturno'], $pid);
            }
        }

        $puestosMap = [];
        $defaultPuestoId = null;
        foreach ($pdo->query("SELECT id, codigo_sufijo, nombre FROM ceps_puestos")->fetchAll() as $pu) {
            if ($pu['codigo_sufijo'] === '') {
                $defaultPuestoId = (int) $pu['id'];
            }
            $puestosMap[self::normText((string) $pu['nombre'])] = (int) $pu['id'];
            if ($pu['codigo_sufijo'] !== '') {
                $puestosMap[self::normText((string) $pu['codigo_sufijo'])] = (int) $pu['id'];
            }
        }

        $pdo->beginTransaction();
        try {
            $inserted = 0;
            $updated = 0;
            $importedNums = [];
            $markMissingBaja = !empty($raw['mark_missing_baja']);

            $findStmt = $pdo->prepare("SELECT id, qr_token FROM ceps_empleados WHERE numero_empleado = ? LIMIT 1");
            $insStmt = $pdo->prepare("
                INSERT INTO ceps_empleados (numero_empleado, folio_rh, nombre_completo, puesto_id, planta_base_id, qr_token, turno, rol, estatus, activo)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'GUARDIA', ?, ?)
            ");
            $updStmt = $pdo->prepare("
                UPDATE ceps_empleados
                SET folio_rh = COALESCE(?, folio_rh), nombre_completo = ?, puesto_id = ?, planta_base_id = ?, turno = ?, estatus = ?, activo = ?
                WHERE id = ?
            ");

            foreach ($rows as $r) {
                $numEmp = trim((string) ($r['numero_empleado'] ?? ''));
                $folioRh = trim((string) ($r['folio_rh'] ?? ''));
                $nombre = trim((string) ($r['nombre_completo'] ?? ''));
                if ($nombre === '' || ($numEmp === '' && $folioRh === '')) {
                    continue;
                }
                if ($numEmp === '') {
                    $numEmp = 'RH-' . strtoupper(preg_replace('/[^A-Za-z0-9\-]/', '', $folioRh));
                }

                $pbKey = self::normText((string) ($r['punto_base'] ?? ''));
                $plantaId = $plantasMap[$pbKey] ?? ($plantasMap['OTROS'] ?? null);

                $puKey = self::normText((string) ($r['puesto'] ?? ''));
                $puestoId = $puestosMap[$puKey] ?? $defaultPuestoId;

                $turnoRaw = self::normText((string) ($r['turno'] ?? 'MATUTINO'));
                $turno = str_contains($turnoRaw, 'NOC') ? 'NOCTURNO' : (str_contains($turnoRaw, 'MIX') ? 'MIXTO' : 'MATUTINO');

                $estRaw = self::normText((string) ($r['estatus'] ?? 'ACTIVO'));
                if (str_contains($estRaw, 'INCAP')) {
                    $estatus = 'Incapacidad';
                } elseif (str_contains($estRaw, 'BAJA')) {
                    $estatus = 'Baja';
                } elseif (str_contains($estRaw, 'SUSP')) {
                    $estatus = 'Suspendido';
                } else {
                    $estatus = 'Activo';
                }
                $activo = $estatus === 'Activo' ? 1 : 0;
                $importedNums[] = $numEmp;

                $findStmt->execute([$numEmp]);
                $existing = $findStmt->fetch(PDO::FETCH_ASSOC);
                if ($existing) {
                    $updStmt->execute([
                        $folioRh !== '' ? $folioRh : null,
                        $nombre,
                        $puestoId,
                        $plantaId,
                        $turno,
                        $estatus,
                        $activo,
                        (int) $existing['id'],
                    ]);
                    $updated++;
                } else {
                    $qrToken = 'CEPS-QR-' . strtoupper(bin2hex(random_bytes(5)));
                    $insStmt->execute([
                        $numEmp,
                        $folioRh !== '' ? $folioRh : null,
                        $nombre,
                        $puestoId,
                        $plantaId,
                        $qrToken,
                        $turno,
                        $estatus,
                        $activo,
                    ]);
                    $inserted++;
                }
            }

            $bajasMarcadas = 0;
            if ($markMissingBaja && count($importedNums) > 0) {
                $placeholders = implode(',', array_fill(0, count($importedNums), '?'));
                $bajaStmt = $pdo->prepare("UPDATE ceps_empleados SET estatus = 'Baja', activo = 0 WHERE estatus = 'Activo' AND numero_empleado NOT IN ({$placeholders})");
                $bajaStmt->execute($importedNums);
                $bajasMarcadas = $bajaStmt->rowCount();
            }

            $pdo->commit();
            return ['status' => 'ok', 'inserted' => $inserted, 'updated' => $updated, 'bajas_marcadas' => $bajasMarcadas];
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            http_response_code(500);
            return ['status' => 'error', 'message' => $e->getMessage()];
        }
    }
}
