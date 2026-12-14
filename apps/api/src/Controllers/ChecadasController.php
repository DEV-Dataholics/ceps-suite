<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;

class ChecadasController
{
    public static function ensureSchema(): void
    {
        $pdo = Database::conn();
        $cols = $pdo->query("SHOW COLUMNS FROM ceps_checadas")->fetchAll(\PDO::FETCH_COLUMN);
        if (!in_array('es_contingencia', $cols, true)) {
            $pdo->exec("ALTER TABLE ceps_checadas MODIFY COLUMN tipo_evento ENUM('ENTRADA','COMIDA','SALIDA','SALIDA_PERMISO','ENTRADA_PERMISO') NOT NULL");
            $pdo->exec("ALTER TABLE ceps_checadas ADD COLUMN es_contingencia TINYINT(1) NOT NULL DEFAULT 0 AFTER notas");
            $pdo->exec("ALTER TABLE ceps_checadas ADD COLUMN contingencia_motivo VARCHAR(255) NULL AFTER es_contingencia");
            $pdo->exec("ALTER TABLE ceps_checadas ADD COLUMN registrado_por_usuario_id BIGINT UNSIGNED NULL AFTER contingencia_motivo");
            $pdo->exec("ALTER TABLE ceps_checadas ADD COLUMN registrado_por_nombre VARCHAR(160) NULL AFTER registrado_por_usuario_id");
            $pdo->exec("ALTER TABLE ceps_checadas ADD COLUMN puesto_cubierto_sufijo VARCHAR(16) NULL AFTER codigo_desglose");
        }
        $pCols = $pdo->query("SHOW COLUMNS FROM ceps_plantas")->fetchAll(\PDO::FETCH_COLUMN);
        if (!in_array('requiere_selfie', $pCols, true)) {
            $pdo->exec("ALTER TABLE ceps_plantas ADD COLUMN requiere_selfie TINYINT(1) NOT NULL DEFAULT 0 AFTER activa");
        }
    }

    public static function index(): array
    {
        self::ensureSchema();
        $pdo = Database::conn();
        $fecha = $_GET['fecha'] ?? '';
        $sql = "SELECT c.*,
                    e.numero_empleado, e.folio_rh,
                    COALESCE(e.nombre_completo, c.nombre_externo) AS guardia_nombre,
                    COALESCE(c.puesto_cubierto_sufijo, pu.codigo_sufijo) AS codigo_sufijo,
                    pu.nombre AS puesto_nombre,
                    pb.codigo_planta AS planta_base_codigo, pb.nombre AS planta_base_nombre,
                    pc.codigo_planta AS planta_cubierta_codigo, pc.nombre AS planta_cubierta_nombre,
                    pc.codigo_matutino, pc.codigo_nocturno,
                    pc.cruza_medianoche, z.nombre AS zona_nombre
                FROM ceps_checadas c
                LEFT JOIN ceps_empleados e ON e.id = c.empleado_id
                LEFT JOIN ceps_puestos pu ON pu.id = e.puesto_id
                LEFT JOIN ceps_plantas pb ON pb.id = c.planta_base_id
                JOIN ceps_plantas pc ON pc.id = c.planta_cubierta_id
                JOIN ceps_zonas z ON z.id = pc.zona_id";
        $params = [];
        if ($fecha !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha)) {
            $sql .= ' WHERE c.fecha_operativa = ?';
            $params[] = $fecha;
        }
        $sql .= ' ORDER BY c.hora_registro DESC LIMIT 250';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return ['status' => 'ok', 'data' => $stmt->fetchAll()];
    }

    public static function togglePlantaSelfie(array $actor, int $plantaId): array
    {
        self::ensureSchema();
        if (!in_array($actor['perfil'] ?? '', ['Jefe de Grupo / Supervisor', 'Administrador'], true)) {
            http_response_code(403);
            return ['status' => 'error', 'message' => 'Solo Jefe de Grupo / Supervisor o Administrador pueden configurar selfie por planta.'];
        }
        $raw = json_decode(file_get_contents('php://input') ?: '[]', true) ?: [];
        $req = !empty($raw['requiere_selfie']) ? 1 : 0;
        $pdo = Database::conn();
        $pdo->prepare("UPDATE ceps_plantas SET requiere_selfie = ? WHERE id = ?")->execute([$req, $plantaId]);
        return ['status' => 'ok', 'requiere_selfie' => (bool) $req];
    }

    public static function create(?array $actor = null): array
    {
        self::ensureSchema();
        $pdo = Database::conn();
        $raw = json_decode(file_get_contents('php://input') ?: '[]', true);
        $data = is_array($raw) && ! empty($raw) ? $raw : $_POST;

        $plantaCubId = (int) ($data['planta_cubierta_id'] ?? 0);
        if ($plantaCubId <= 0) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Seleccione una planta cubierta.'];
        }

        $esOtros = filter_var($data['es_cubre_descanso'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
        $empId = ! empty($data['empleado_id']) ? (int) $data['empleado_id'] : null;
        $qrToken = trim((string) ($data['qr_token'] ?? ''));

        if ($empId === null && $qrToken !== '') {
            $sEmp = $pdo->prepare('SELECT id, planta_base_id, puesto_id FROM ceps_empleados WHERE qr_token = ? OR numero_empleado = ? LIMIT 1');
            $sEmp->execute([$qrToken, $qrToken]);
            $found = $sEmp->fetch();
            if ($found) {
                $empId = (int) $found['id'];
            }
        }

        $nombreExterno = trim((string) ($data['nombre_externo'] ?? '')) ?: null;
        if (! $empId && ! $nombreExterno) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Seleccione un guardia o capture nombre de cubre-descanso.'];
        }

        // Verificar Manifiesto Legal LFT firmado en primer registro del guardia
        if ($empId !== null) {
            ConsignaController::ensureSchema();
            $mStmt = $pdo->prepare("SELECT id FROM ceps_manifiestos_lft WHERE empleado_id = ? LIMIT 1");
            $mStmt->execute([$empId]);
            if (!$mStmt->fetchColumn()) {
                http_response_code(428);
                return [
                    'status'            => 'error',
                    'requires_manifest' => true,
                    'empleado_id'       => $empId,
                    'message'           => 'Firma de Manifiesto Legal LFT requerida antes de su primer registro.',
                ];
            }
        }

        $esContingencia = filter_var($data['es_contingencia'] ?? false, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
        $contingenciaMotivo = trim((string) ($data['contingencia_motivo'] ?? '')) ?: null;
        if ($esContingencia === 1) {
            if (!in_array($actor['perfil'] ?? '', ['Jefe de Grupo / Supervisor', 'Administrador'], true)) {
                http_response_code(403);
                return ['status' => 'error', 'message' => 'Solo Jefe de Grupo / Supervisor o Administrador pueden usar Modo Contingencia.'];
            }
            if ($contingenciaMotivo === null) {
                http_response_code(422);
                return ['status' => 'error', 'message' => 'El motivo es obligatorio en Modo Contingencia.'];
            }
        }

        $tipoEvento = in_array($data['tipo_evento'] ?? 'ENTRADA', ['ENTRADA', 'COMIDA', 'SALIDA', 'SALIDA_PERMISO', 'ENTRADA_PERMISO'], true)
            ? $data['tipo_evento']
            : 'ENTRADA';
        $turno = ($data['turno'] ?? 'MATUTINO') === 'NOCTURNO' ? 'NOCTURNO' : 'MATUTINO';
        $metodo = in_array($data['metodo_escaneo'] ?? 'QR', ['QR', 'BARRAS', 'MANUAL'], true) ? $data['metodo_escaneo'] : 'QR';
        $incidencia = trim((string) ($data['incidencia_codigo'] ?? 'A')) ?: 'A';

        $ahora = date('Y-m-d H:i:s');
        $horaInt = (int) date('H');
        $fechaOp = ($turno === 'NOCTURNO' && $horaInt < 12)
            ? date('Y-m-d', strtotime('-1 day'))
            : date('Y-m-d');

        $festivoStmt = $pdo->prepare('SELECT COUNT(*) FROM ceps_dias_festivos WHERE fecha = ? AND es_lft = 1');
        $festivoStmt->execute([$fechaOp]);
        $esFestivo = (int) $festivoStmt->fetchColumn() > 0 ? 1 : 0;

        $plStmt = $pdo->prepare('SELECT codigo_planta, codigo_matutino, codigo_nocturno, cruza_medianoche, requiere_selfie FROM ceps_plantas WHERE id = ?');
        $plStmt->execute([$plantaCubId]);
        $plRow = $plStmt->fetch();
        $codigoTurno = $turno === 'NOCTURNO'
            ? (string) (($plRow['codigo_nocturno'] ?? '') !== '' ? $plRow['codigo_nocturno'] : ($plRow['codigo_planta'] ?? $plantaCubId))
            : (string) (($plRow['codigo_matutino'] ?? '') !== '' ? $plRow['codigo_matutino'] : ($plRow['codigo_planta'] ?? $plantaCubId));

        $selfieB64 = (string) ($data['selfie_base64'] ?? '');
        if ((int) ($plRow['requiere_selfie'] ?? 0) === 1 && $esContingencia === 0 && $selfieB64 === '') {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Esta planta requiere fotografía de evidencia para registrar la checada.'];
        }

        $plBaseId = ! empty($data['planta_base_id']) ? (int) $data['planta_base_id'] : null;
        $sufijoGuardia = '';
        if ($empId) {
            $eStmt = $pdo->prepare('SELECT e.planta_base_id, p.codigo_sufijo FROM ceps_empleados e LEFT JOIN ceps_puestos p ON p.id = e.puesto_id WHERE e.id = ?');
            $eStmt->execute([$empId]);
            $eRow = $eStmt->fetch();
            if ($eRow) {
                $plBaseId = $plBaseId ?: ($eRow['planta_base_id'] ? (int) $eRow['planta_base_id'] : null);
                $sufijoGuardia = (string) ($eRow['codigo_sufijo'] ?? '');
            }
        }
        $sufijoOverride = array_key_exists('puesto_cubierto_sufijo', $data) && $data['puesto_cubierto_sufijo'] !== null
            ? trim((string) $data['puesto_cubierto_sufijo'])
            : $sufijoGuardia;
        $codigoDesglose = $codigoTurno . $sufijoOverride;

        $selfiePath = null;
        if ($selfieB64 !== '' && preg_match('/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i', $selfieB64, $m)) {
            $dir = dirname(__DIR__, 2) . '/writable/selfies';
            if (! is_dir($dir)) {
                mkdir($dir, 0775, true);
            }
            $ext = strtolower($m[1]) === 'jpeg' ? 'jpg' : strtolower($m[1]);
            $fn = 'selfie_' . date('YmdHis') . '_' . bin2hex(random_bytes(3)) . '.' . $ext;
            file_put_contents($dir . '/' . $fn, base64_decode($m[2]));
            $selfiePath = '/api/v1/checadas/selfie/' . $fn;
        }

        $permisoMin = 0;
        $horasLabMin = 0;
        if ($tipoEvento === 'COMIDA') {
            // Comida automática de 30 min que NO se descuenta de la jornada
            $permisoMin = 30;
        } elseif ($tipoEvento === 'ENTRADA_PERMISO') {
            $whereGuard = $empId ? 'empleado_id = ?' : 'empleado_id IS NULL AND nombre_externo = ?';
            $guardParam = $empId ?: $nombreExterno;
            $pStmt = $pdo->prepare("SELECT hora_registro FROM ceps_checadas WHERE {$whereGuard} AND fecha_operativa = ? AND tipo_evento = 'SALIDA_PERMISO' ORDER BY id DESC LIMIT 1");
            $pStmt->execute([$guardParam, $fechaOp]);
            $salPerm = $pStmt->fetchColumn();
            if ($salPerm) {
                $permisoMin = max(0, (int) round((strtotime($ahora) - strtotime((string) $salPerm)) / 60));
            }
        } elseif ($tipoEvento === 'SALIDA') {
            $whereGuard = $empId ? 'empleado_id = ?' : 'empleado_id IS NULL AND nombre_externo = ?';
            $guardParam = $empId ?: $nombreExterno;
            $inStmt = $pdo->prepare("SELECT hora_registro FROM ceps_checadas WHERE {$whereGuard} AND fecha_operativa = ? AND tipo_evento = 'ENTRADA' ORDER BY id ASC LIMIT 1");
            $inStmt->execute([$guardParam, $fechaOp]);
            $ent = $inStmt->fetchColumn();
            if (!$ent) {
                $inFallback = $pdo->prepare("SELECT hora_registro FROM ceps_checadas WHERE {$whereGuard} AND tipo_evento = 'ENTRADA' AND hora_registro >= DATE_SUB(?, INTERVAL 20 HOUR) ORDER BY id DESC LIMIT 1");
                $inFallback->execute([$guardParam, $ahora]);
                $ent = $inFallback->fetchColumn();
            }
            // Solo se restan permisos intrajornada (ENTRADA_PERMISO), nunca COMIDA
            $sumPermStmt = $pdo->prepare("SELECT COALESCE(SUM(permiso_minutos), 0) FROM ceps_checadas WHERE {$whereGuard} AND fecha_operativa = ? AND tipo_evento = 'ENTRADA_PERMISO'");
            $sumPermStmt->execute([$guardParam, $fechaOp]);
            $totalPerm = (int) $sumPermStmt->fetchColumn();
            if ($ent) {
                $bruto = max(0, (int) round((strtotime($ahora) - strtotime((string) $ent)) / 60));
                $horasLabMin = max(0, $bruto - $totalPerm);
            }
        }

        $ins = $pdo->prepare('INSERT INTO ceps_checadas (empleado_id, es_cubre_descanso, nombre_externo, planta_base_id, planta_cubierta_id, tipo_evento, turno, fecha_operativa, hora_registro, metodo_escaneo, latitud, longitud, selfie_path, codigo_desglose, puesto_cubierto_sufijo, incidencia_codigo, es_festivo_lft, permiso_minutos, horas_laboradas_min, notas, es_contingencia, contingencia_motivo, registrado_por_usuario_id, registrado_por_nombre) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
        $ins->execute([
            $empId,
            $esOtros,
            $nombreExterno,
            $plBaseId,
            $plantaCubId,
            $tipoEvento,
            $turno,
            $fechaOp,
            $ahora,
            $metodo,
            isset($data['latitud']) && $data['latitud'] !== '' ? (float) $data['latitud'] : null,
            isset($data['longitud']) && $data['longitud'] !== '' ? (float) $data['longitud'] : null,
            $selfiePath,
            $codigoDesglose,
            $sufijoOverride,
            $incidencia,
            $esFestivo,
            $permisoMin,
            $horasLabMin,
            trim((string) ($data['notas'] ?? '')) ?: null,
            $esContingencia,
            $contingenciaMotivo,
            $actor['id'] ?? null,
            $actor['nombre_completo'] ?? null,
        ]);

        return [
            'status'              => 'ok',
            'id'                  => (int) $pdo->lastInsertId(),
            'fecha_operativa'     => $fechaOp,
            'codigo_desglose'     => $codigoDesglose,
            'es_festivo_lft'      => (bool) $esFestivo,
            'permiso_minutos'     => $permisoMin,
            'horas_laboradas_min' => $horasLabMin,
        ];
    }

    public static function exportExcel(): void
    {
        $rows = self::index()['data'];
        header('Content-Type: application/vnd.ms-excel; charset=utf-8');
        header('Content-Disposition: attachment; filename="CEPS_Checador_Nomina_' . date('Y-m-d') . '.xls"');
        $safe = static function ($v): string {
            $s = str_replace(["\r", "\n"], ' ', (string) ($v ?? ''));
            if (preg_match('/^[=+\-@]/', $s)) {
                $s = "'" . $s;
            }
            return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        };
        echo "\xEF\xBB\xBF<html><head><meta charset='utf-8'></head><body><table border='1'><thead><tr>";
        $cols = ['Fecha', 'Zona', 'Cod. Planta', 'Planta Cubierta', 'Punto Base', 'Clave Desglose', 'Llave Fecha+Desglose', 'No. Emp', 'Folio RH', 'Guardia', 'Puesto', 'Turno', 'Cruza Medianoche', 'Festivo LFT', 'Incidencia', 'Evento', 'Hora', 'Min. Permiso', 'Horas Lab.', 'GPS'];
        foreach ($cols as $c) {
            echo "<th>{$safe($c)}</th>";
        }
        echo '</tr></thead><tbody>';
        foreach ($rows as $r) {
            $llave = ($r['fecha_operativa'] ?? '') . '_' . ($r['codigo_desglose'] ?? '');
            $hrs = $r['horas_laboradas_min'] ? sprintf('%02d:%02d', intdiv((int) $r['horas_laboradas_min'], 60), (int) $r['horas_laboradas_min'] % 60) : '00:00';
            $gps = ($r['latitud'] && $r['longitud']) ? ($r['latitud'] . ', ' . $r['longitud']) : '';
            echo '<tr>';
            echo "<td>{$safe($r['fecha_operativa'])}</td><td>{$safe($r['zona_nombre'])}</td><td>{$safe($r['planta_cubierta_codigo'])}</td><td>{$safe($r['planta_cubierta_nombre'])}</td><td>{$safe($r['planta_base_nombre'] ?: 'Cubre-Descanso')}</td><td>{$safe($r['codigo_desglose'])}</td><td>{$safe($llave)}</td><td>{$safe($r['numero_empleado'] ?: 'OTRO')}</td><td>{$safe($r['folio_rh'])}</td><td>{$safe($r['guardia_nombre'])}</td><td>{$safe($r['puesto_nombre'] ?: 'Oficial')}</td><td>{$safe($r['turno'])}</td><td>{$safe($r['cruza_medianoche'] ? 'SI' : 'NO')}</td><td>{$safe($r['es_festivo_lft'] ? 'SI' : 'NO')}</td><td>{$safe($r['incidencia_codigo'])}</td><td>{$safe($r['tipo_evento'])}</td><td>{$safe($r['hora_registro'])}</td><td>{$safe($r['permiso_minutos'])}</td><td>{$safe($hrs)}</td><td>{$safe($gps)}</td>";
            echo '</tr>';
        }
        echo '</tbody></table></body></html>';
        exit;
    }

    public static function servirSelfie(string $file): void
    {
        $safe = basename($file);
        $path = dirname(__DIR__, 2) . '/writable/selfies/' . $safe;
        if (! is_file($path)) {
            http_response_code(404);
            exit;
        }
        header('Content-Type: ' . (mime_content_type($path) ?: 'image/jpeg'));
        readfile($path);
        exit;
    }
}
