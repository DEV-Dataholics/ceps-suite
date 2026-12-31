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
        if (!in_array('ajuste_puesto', $cols, true)) {
            $pdo->exec("ALTER TABLE ceps_checadas ADD COLUMN ajuste_puesto ENUM('','VPA','VDA') NOT NULL DEFAULT '' AFTER puesto_cubierto_sufijo");
        }
        if (!in_array('client_uuid', $cols, true)) {
            $pdo->exec("ALTER TABLE ceps_checadas ADD COLUMN client_uuid VARCHAR(64) NULL AFTER registrado_por_nombre, ADD UNIQUE KEY uq_checadas_client_uuid (client_uuid)");
        }
        if (!in_array('offline_captured_at', $cols, true)) {
            $pdo->exec("ALTER TABLE ceps_checadas ADD COLUMN offline_captured_at DATETIME NULL AFTER client_uuid");
        }
        if (!in_array('sincronizado_offline', $cols, true)) {
            $pdo->exec("ALTER TABLE ceps_checadas ADD COLUMN sincronizado_offline TINYINT(1) NOT NULL DEFAULT 0 AFTER offline_captured_at");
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
                    pc.cruza_medianoche, pc.latitud AS planta_lat, pc.longitud AS planta_lng, pc.radio_metros AS planta_radio, z.nombre AS zona_nombre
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
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['dentro_perimetro'] = null;
            $r['distancia_metros'] = null;
            if ($r['latitud'] !== null && $r['longitud'] !== null && $r['planta_lat'] !== null && $r['planta_lng'] !== null) {
                $lat1 = deg2rad((float) $r['latitud']);
                $lon1 = deg2rad((float) $r['longitud']);
                $lat2 = deg2rad((float) $r['planta_lat']);
                $lon2 = deg2rad((float) $r['planta_lng']);
                $dlat = $lat2 - $lat1;
                $dlon = $lon2 - $lon1;
                $a = sin($dlat / 2) ** 2 + cos($lat1) * cos($lat2) * (sin($dlon / 2) ** 2);
                $dist = (int) round(6371000 * 2 * asin(min(1.0, sqrt($a))));
                $radio = max(50, (int) ($r['planta_radio'] ?? 250));
                $r['distancia_metros'] = $dist;
                $r['dentro_perimetro'] = $dist <= $radio;
            }
        }
        return ['status' => 'ok', 'data' => $rows];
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

        $clientUuid = trim((string) ($data['client_uuid'] ?? ''));
        if ($clientUuid !== '') {
            $dupStmt = $pdo->prepare('SELECT id FROM ceps_checadas WHERE client_uuid = ? LIMIT 1');
            $dupStmt->execute([$clientUuid]);
            $dupId = $dupStmt->fetchColumn();
            if ($dupId) {
                return ['status' => 'ok', 'id' => (int) $dupId, 'duplicate_skipped' => true];
            }
        }
        $offlineCapturedAtRaw = trim((string) ($data['offline_captured_at'] ?? ''));
        $offlineCapturedAt = null;
        if ($offlineCapturedAtRaw !== '' && preg_match('/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/', $offlineCapturedAtRaw)) {
            $offlineCapturedAt = str_replace('T', ' ', substr($offlineCapturedAtRaw, 0, 19));
        }
        $sincronizadoOffline = $offlineCapturedAt !== null ? 1 : (int) (!empty($data['sincronizado_offline']) ? 1 : 0);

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
        $refTs = $offlineCapturedAt ? strtotime($offlineCapturedAt) : time();
        $refHour = (int) date('H', $refTs);
        $fechaOp = ($turno === 'NOCTURNO' && $refHour < 12)
            ? date('Y-m-d', strtotime('-1 day', $refTs))
            : date('Y-m-d', $refTs);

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
        if (strcasecmp($sufijoOverride, 'Oficial') === 0) {
            $sufijoOverride = '';
        }
        $codigoDesglose = $codigoTurno . $sufijoOverride;
        $ajustePuesto = strtoupper(trim((string) ($data['ajuste_puesto'] ?? '')));
        if (!in_array($ajustePuesto, ['', 'VPA', 'VDA'], true)) {
            $ajustePuesto = '';
        }

        // Guardar fotografía de evidencia del punto si viene en base64
        $selfiePath = null;
        if ($selfieB64 !== '' && preg_match('/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i', $selfieB64, $m)) {
            $dir = dirname(__DIR__, 2) . '/writable/evidencias';
            if (! is_dir($dir)) {
                mkdir($dir, 0775, true);
            }
            $ext = strtolower($m[1]) === 'jpeg' ? 'jpg' : strtolower($m[1]);
            $fn = 'evidencia_' . date('YmdHis') . '_' . bin2hex(random_bytes(3)) . '.' . $ext;
            file_put_contents($dir . '/' . $fn, base64_decode($m[2]));
            $selfiePath = '/api/v1/checadas/evidencia/' . $fn;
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

        $ins = $pdo->prepare('INSERT INTO ceps_checadas (empleado_id, es_cubre_descanso, nombre_externo, planta_base_id, planta_cubierta_id, tipo_evento, turno, fecha_operativa, hora_registro, metodo_escaneo, latitud, longitud, selfie_path, codigo_desglose, puesto_cubierto_sufijo, ajuste_puesto, incidencia_codigo, es_festivo_lft, permiso_minutos, horas_laboradas_min, notas, es_contingencia, contingencia_motivo, registrado_por_usuario_id, registrado_por_nombre, client_uuid, offline_captured_at, sincronizado_offline) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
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
            $ajustePuesto,
            $incidencia,
            $esFestivo,
            $permisoMin,
            $horasLabMin,
            trim((string) ($data['notas'] ?? '')) ?: null,
            $esContingencia,
            $contingenciaMotivo,
            isset($actor['id']) ? (int) $actor['id'] : null,
            $actor['nombre_completo'] ?? ($actor['nombre'] ?? null),
            $clientUuid !== '' ? $clientUuid : null,
            $offlineCapturedAt,
            $sincronizadoOffline,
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
        $pdo = Database::conn();
        SabanaController::ensureTable($pdo);

        $anio = (int) ($_GET['anio'] ?? date('o'));
        $semana = (int) ($_GET['semana'] ?? date('W'));
        $zona = trim((string) ($_GET['zona'] ?? ''));
        $plantaId = (int) ($_GET['planta_id'] ?? 0);

        [$lunes, $domingo] = SabanaController::weekBounds($anio, $semana);

        // 1. Consolidar jornadas (1 fila por empleado_id/nombre_externo + fecha_operativa)
        $sql = "SELECT c.*,
                    e.numero_empleado, e.folio_rh,
                    COALESCE(e.nombre_completo, c.nombre_externo) AS guardia_nombre,
                    pu.codigo_sufijo, pu.nombre AS puesto_nombre,
                    pb.codigo_planta AS planta_base_codigo, pb.nombre AS planta_base_nombre,
                    pc.codigo_planta AS planta_cubierta_codigo, pc.nombre AS planta_cubierta_nombre,
                    pc.codigo_matutino, pc.codigo_nocturno, z.nombre AS zona_nombre
                FROM ceps_checadas c
                LEFT JOIN ceps_empleados e ON e.id = c.empleado_id
                LEFT JOIN ceps_puestos pu ON pu.id = e.puesto_id
                LEFT JOIN ceps_plantas pb ON pb.id = c.planta_base_id
                JOIN ceps_plantas pc ON pc.id = c.planta_cubierta_id
                JOIN ceps_zonas z ON z.id = pc.zona_id
                WHERE c.fecha_operativa BETWEEN ? AND ?";
        $params = [$lunes, $domingo];
        if ($zona !== '' && $zona !== 'TODAS') {
            $sql .= ' AND z.nombre = ?';
            $params[] = $zona;
        }
        if ($plantaId > 0) {
            $sql .= ' AND c.planta_cubierta_id = ?';
            $params[] = $plantaId;
        }
        $sql .= ' ORDER BY c.fecha_operativa ASC, c.hora_registro ASC';
        $st = $pdo->prepare($sql);
        $st->execute($params);
        $eventos = $st->fetchAll();

        $jornadas = [];
        foreach ($eventos as $ev) {
            $empKey = $ev['empleado_id'] ? ('E_' . $ev['empleado_id']) : ('X_' . ($ev['nombre_externo'] ?: $ev['id']));
            $key = $ev['fecha_operativa'] . '|' . $empKey;
            if (! isset($jornadas[$key])) {
                $jornadas[$key] = ['meta' => $ev, 'eventos' => []];
            }
            $jornadas[$key]['eventos'][] = $ev;
        }

        // Hoja 1: BASE DE DATOS (Columna A vacia; B1 vacia; C1..U1 encabezados)
        $baseRows = [];
        $baseRows[] = [
            'C' => 'Fecha',
            'D' => 'Semana',
            'E' => 'No. Empleado',
            'F' => 'Nombre de Empleado',
            'G' => 'Punto Base',
            'H' => 'Turno',
            'I' => 'Puesto',
            'J' => 'Entrada',
            'K' => 'Salida',
            'L' => 'Planta',
            'M' => 'Puesto',
            'N' => 'Código Planta',
            'O' => 'Código Desglose',
            'P' => 'Salida Comida',
            'Q' => 'Entrada Comida',
            'R' => 'Salida Permiso',
            'S' => 'Entrada Permiso',
            'T' => 'Horas Permiso',
            'U' => 'Horas Laboradas',
            'V' => 'Ajuste Puesto (VPA / VDA)',
        ];

        $fmtHM = static function (int $mins): string {
            $m = max(0, $mins);
            return sprintf('%02d:%02d', intdiv($m, 60), $m % 60);
        };

        foreach ($jornadas as $j) {
            $m = $j['meta'];
            $fechaOp = (string) $m['fecha_operativa'];
            $excelSerial = (int) round((strtotime($fechaOp . ' 00:00:00 UTC') / 86400) + 25569);

            $turno = (string) ($m['turno'] ?? 'MATUTINO');
            $codPlanta = $turno === 'NOCTURNO'
                ? ((string) ($m['codigo_nocturno'] ?: $m['planta_cubierta_codigo']))
                : ((string) ($m['codigo_matutino'] ?: $m['planta_cubierta_codigo']));
            $sufijo = (string) ($m['codigo_sufijo'] ?? '');
            $codDesglose = (string) ($m['codigo_desglose'] ?: ($codPlanta . $sufijo));

            $entrada = '';
            $salida = '';
            $salComida = '';
            $entComida = '';
            $salPerm = '';
            $entPerm = '';
            $tEnt = null;
            $tSal = null;
            $tSalPerm = null;
            $permMins = 0;

            foreach ($j['eventos'] as $ev) {
                $ts = strtotime((string) $ev['hora_registro']);
                $hhmm = date('H:i', $ts);
                switch ($ev['tipo_evento']) {
                    case 'ENTRADA':
                        if ($entrada === '') {
                            $entrada = $hhmm;
                            $tEnt = $ts;
                        }
                        break;
                    case 'SALIDA':
                        $salida = $hhmm;
                        $tSal = $ts;
                        break;
                    case 'COMIDA':
                    case 'COMIDA_30':
                        if ($salComida === '') {
                            $salComida = $hhmm;
                            $entComida = date('H:i', $ts + 1800);
                        }
                        break;
                    case 'SALIDA_PERMISO':
                        if ($salPerm === '') {
                            $salPerm = $hhmm;
                        }
                        $tSalPerm = $ts;
                        break;
                    case 'ENTRADA_PERMISO':
                        $entPerm = $hhmm;
                        if ($tSalPerm !== null && $ts > $tSalPerm) {
                            $permMins += (int) round(($ts - $tSalPerm) / 60);
                            $tSalPerm = null;
                        } elseif (! empty($ev['permiso_minutos'])) {
                            $permMins += (int) $ev['permiso_minutos'];
                        }
                        break;
                }
            }

            $labMins = 0;
            if ($tEnt !== null && $tSal !== null) {
                $bruto = max(0, (int) round(($tSal - $tEnt) / 60));
                $labMins = max(0, $bruto - $permMins);
            }

            $noEmp = (string) ($m['numero_empleado'] ?: ($m['folio_rh'] ?: 'OTROS'));
            $baseRows[] = [
                'B' => "{$excelSerial} {$codDesglose}",
                'C' => date('d/m/Y', strtotime($fechaOp)),
                'D' => $semana,
                'E' => $noEmp,
                'F' => (string) $m['guardia_nombre'],
                'G' => (string) ($m['planta_base_nombre'] ?: 'Apoyo / Otros'),
                'H' => $turno,
                'I' => (string) ($m['puesto_nombre'] ?: 'Oficial'),
                'J' => $entrada,
                'K' => $salida,
                'L' => (string) $m['planta_cubierta_nombre'],
                'M' => $sufijo,
                'N' => $codPlanta,
                'O' => trim((string) preg_replace('/\s*\bOficial\b/i', '', (string) $codDesglose)),
                'P' => $salComida,
                'Q' => $entComida,
                'R' => $salPerm,
                'S' => $entPerm,
                'T' => $fmtHM($permMins),
                'U' => $fmtHM($labMins),
                'V' => (static function (array $evs): string {
                    foreach ($evs as $ev) {
                        $aj = strtoupper(trim((string) ($ev['ajuste_puesto'] ?? '')));
                        if (in_array($aj, ['VPA', 'VDA'], true)) return $aj;
                    }
                    return '';
                })($j['eventos']),
            ];
        }

        // Hoja 2: SABANA SEMANAL
        $sab = SabanaController::index();
        $sabRows = [];
        $sabRows[] = [
            'A' => 'No. Empleado',
            'B' => 'Nombre de Empleado',
            'C' => 'Punto Base',
            'D' => 'Turno',
            'E' => 'Puesto',
            'F' => 'Lunes (' . ($sab['dias'][0] ?? '') . ')',
            'G' => 'Martes (' . ($sab['dias'][1] ?? '') . ')',
            'H' => 'Miércoles (' . ($sab['dias'][2] ?? '') . ')',
            'I' => 'Jueves (' . ($sab['dias'][3] ?? '') . ')',
            'J' => 'Viernes (' . ($sab['dias'][4] ?? '') . ')',
            'K' => 'Sábado (' . ($sab['dias'][5] ?? '') . ')',
            'L' => 'Domingo (' . ($sab['dias'][6] ?? '') . ')',
            'M' => 'Horas Semana',
            'N' => 'Tiempo Extra',
            'O' => 'Observaciones',
        ];
        $colLetters = ['F', 'G', 'H', 'I', 'J', 'K', 'L'];
        foreach ($sab['filas'] as $f) {
            $r = [
                'A' => (string) ($f['numero_empleado'] ?: ($f['folio_rh'] ?: 'OTROS')),
                'B' => (string) $f['nombre_completo'],
                'C' => (string) $f['planta_base'],
                'D' => (string) $f['turno'],
                'E' => (string) $f['puesto'],
            ];
            $obsList = [];
            foreach ($sab['dias'] as $dIdx => $fecha) {
                $cel = $f['celdas'][$fecha] ?? ['tipo' => 'VACIO', 'valor' => ''];
                $val = $cel['tipo'] === 'VACIO' ? 'VACÍO' : trim((string) preg_replace('/\s*\bOficial\b/i', '', (string) $cel['valor']));
                if ($cel['tipo'] === 'CHECADA' && ! empty($cel['ajuste_puesto'])) {
                    $val = trim($val . ' ' . $cel['ajuste_puesto']);
                }
                $r[$colLetters[$dIdx]] = $val;
                if (! empty($cel['ajuste_puesto'])) {
                    $obsList[] = substr($fecha, 5) . ': ' . $cel['ajuste_puesto'];
                }
                if (! empty($cel['observaciones'])) {
                    $obsList[] = substr($fecha, 5) . ': ' . $cel['observaciones'];
                }
            }
            $r['M'] = number_format((float) $f['horas_semana'], 2);
            $r['N'] = number_format((float) $f['tiempo_extra_h'], 2);
            $r['O'] = implode(' | ', $obsList);
            $sabRows[] = $r;
        }

        $bin = \CepsSuite\XlsxBuilder::buildBinary([
            ['name' => 'BASE DE DATOS', 'rows' => $baseRows],
            ['name' => 'SABANA SEMANAL', 'rows' => $sabRows],
        ]);

        while (ob_get_level() > 0) { ob_end_clean(); }
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="CEPS_Nomina_Sem' . $semana . '_' . $anio . '.xlsx"');
        header('Content-Length: ' . strlen($bin));
        header('Cache-Control: no-store, no-cache, must-revalidate');
        echo $bin;
        exit;
    }

    public static function servirEvidencia(string $file): void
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
