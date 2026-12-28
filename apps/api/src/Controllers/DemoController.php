<?php

declare(strict_types=1);

namespace CepsSuite\Controllers;

use CepsSuite\Database;
use PDO;

final class DemoController
{
    private const DEMO_SIG_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAP5FD6H1kV6MAAAAAElFTkSuQmCC';

    private static function requireAdmin(array $actor): void
    {
        $perfil = trim((string) ($actor['perfil'] ?? ''));
        if ($perfil !== 'Administrador' && strtoupper($perfil) !== 'ADMIN') {
            http_response_code(403);
            echo json_encode(['status' => 'error', 'message' => 'Solo el perfil Administrador puede ejecutar utilidades de demostración.'], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    private static function ensureDemoColumns(PDO $pdo): void
    {
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS ceps_sabana_excepciones (
                id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                empleado_id BIGINT UNSIGNED NOT NULL,
                fecha DATE NOT NULL,
                codigo_excepcion VARCHAR(16) NOT NULL,
                observaciones VARCHAR(255) NULL,
                descuento_nomina TINYINT(1) NOT NULL DEFAULT 0,
                aplica_facturacion TINYINT(1) NOT NULL DEFAULT 0,
                registrado_por VARCHAR(160) NULL,
                es_demo TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_sab_emp_fecha (empleado_id, fecha)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");

        try {
            $col = $pdo->query("SHOW COLUMNS FROM ceps_rondines_recorridos LIKE 'semaforo'")->fetch(PDO::FETCH_ASSOC);
            if ($col && isset($col['Type']) && !str_contains((string) $col['Type'], 'AMARILLO')) {
                $pdo->exec("ALTER TABLE ceps_rondines_recorridos MODIFY COLUMN semaforo ENUM('VERDE','AMARILLO','ROJO','EN_CURSO') NOT NULL DEFAULT 'EN_CURSO'");
            }
            $rCols = $pdo->query("SHOW COLUMNS FROM ceps_rondines_recorridos")->fetchAll(PDO::FETCH_COLUMN);
            if (!in_array('retrasos_count', $rCols, true)) {
                $pdo->exec("ALTER TABLE ceps_rondines_recorridos ADD COLUMN retrasos_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER duracion_minutos");
            }
            if (!in_array('saltos_count', $rCols, true)) {
                $pdo->exec("ALTER TABLE ceps_rondines_recorridos ADD COLUMN saltos_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER retrasos_count");
            }
            $lCols = $pdo->query("SHOW COLUMNS FROM ceps_rondines_lecturas")->fetchAll(PDO::FETCH_COLUMN);
            if (!in_array('tramo_minutos', $lCols, true)) {
                $pdo->exec("ALTER TABLE ceps_rondines_lecturas ADD COLUMN tramo_minutos INT UNSIGNED NOT NULL DEFAULT 0 AFTER longitud");
            }
            if (!in_array('fuera_secuencia', $lCols, true)) {
                $pdo->exec("ALTER TABLE ceps_rondines_lecturas ADD COLUMN fuera_secuencia TINYINT(1) NOT NULL DEFAULT 0 AFTER tramo_minutos");
            }
            if (!in_array('motivo_manual', $lCols, true)) {
                $pdo->exec("ALTER TABLE ceps_rondines_lecturas ADD COLUMN motivo_manual VARCHAR(255) NULL AFTER fuera_secuencia");
            }
            $pdo->exec("ALTER TABLE ceps_rondines_lecturas MODIFY COLUMN metodo ENUM('QR','NFC','MANUAL') NOT NULL DEFAULT 'QR'");
        } catch (\Throwable $e) {
        }

        foreach (['ceps_checadas', 'ceps_sabana_excepciones', 'ceps_equipos_consigna', 'ceps_manifiestos_lft', 'ceps_rondines_recorridos', 'ceps_rondines_lecturas'] as $tbl) {
            try {
                if (!$pdo->query("SHOW COLUMNS FROM {$tbl} LIKE 'es_demo'")->fetch()) {
                    $pdo->exec("ALTER TABLE {$tbl} ADD COLUMN es_demo TINYINT(1) NOT NULL DEFAULT 0");
                }
            } catch (\Throwable $e) {
            }
        }
    }

    private static function deleteDemoRows(PDO $pdo): array
    {
        $counts = [];
        foreach (['ceps_rondines_lecturas', 'ceps_rondines_recorridos', 'ceps_manifiestos_lft', 'ceps_equipos_consigna', 'ceps_checadas', 'ceps_sabana_excepciones'] as $tbl) {
            try {
                $counts[$tbl] = $pdo->exec("DELETE FROM {$tbl} WHERE es_demo = 1");
            } catch (\Throwable $e) {
                $counts[$tbl] = 0;
            }
        }
        return $counts;
    }

    public static function limpiar(array $actor): array
    {
        self::requireAdmin($actor);
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        if (trim((string) ($raw['confirmacion'] ?? '')) !== 'LIMPIAR DEMO') {
            http_response_code(400);
            return ['status' => 'error', 'message' => 'Debe escribir exactamente LIMPIAR DEMO para confirmar.'];
        }
        $pdo = Database::conn();
        self::ensureDemoColumns($pdo);
        $deleted = self::deleteDemoRows($pdo);
        return [
            'status' => 'ok',
            'deleted' => $deleted,
            'message' => 'Datos de demostración eliminados. Catálogos, cuentas, rondines reales y padrón intactos.',
        ];
    }

    public static function cargar(array $actor): array
    {
        self::requireAdmin($actor);
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $anio = max(2024, min(2035, (int) ($raw['anio'] ?? 2026)));
        $semanaInicial = max(1, min(53, (int) ($raw['semana'] ?? 49)));
        $duracion = in_array((int) ($raw['duracion'] ?? 4), [1, 4], true) ? (int) ($raw['duracion'] ?? 4) : 4;

        $pdo = Database::conn();
        self::ensureDemoColumns($pdo);
        self::deleteDemoRows($pdo);

        $festivosMap = [];
        try {
            foreach ($pdo->query("SELECT fecha FROM ceps_dias_festivos WHERE es_lft = 1")->fetchAll(PDO::FETCH_COLUMN) as $fd) {
                $festivosMap[(string) $fd] = true;
            }
        } catch (\Throwable $e) {
        }
        $festivosMap["{$anio}-12-25"] = true;
        $festivosMap[($anio + 1) . "-01-01"] = true;

        $plantas = $pdo->query("SELECT id, codigo_planta, nombre, codigo_matutino, codigo_nocturno FROM ceps_plantas ORDER BY id ASC")->fetchAll();
        $plantaById = [];
        foreach ($plantas as $p) {
            $plantaById[(int) $p['id']] = $p;
        }
        $findPlant = static function (array $needles) use ($plantas): ?array {
            foreach ($needles as $needle) {
                $uNeedle = mb_strtoupper($needle, 'UTF-8');
                foreach ($plantas as $p) {
                    $hay = mb_strtoupper(($p['codigo_planta'] ?? '') . ' ' . ($p['nombre'] ?? ''), 'UTF-8');
                    if (str_contains($hay, $uNeedle)) {
                        return $p;
                    }
                }
            }
            return $plantas[0] ?? null;
        };

        $targetPlants = [
            $findPlant(['BRP 1', 'BRP1']),
            $findPlant(['BRP 3', 'BRP3']),
            $findPlant(['AXIAL']),
            $findPlant(['AMPERE']),
            $findPlant(['INVENTEC 1', 'INVENTEC']),
            $findPlant(['CEPS PASO DEL NORTE', 'CEPS']),
        ];

        $eqSpecs = [
            ['359011220001001', 'Samsung Galaxy A15', '656-101-2001', 'FAC-DEMO-2026-01'],
            ['359011220001002', 'Motorola Moto G24', '656-101-2002', 'FAC-DEMO-2026-02'],
            ['359011220001003', 'Xiaomi Redmi 13C', '656-101-2003', 'FAC-DEMO-2026-03'],
            ['359011220001004', 'Samsung Galaxy Tab A9', '656-101-2004', 'FAC-DEMO-2026-04'],
            ['359011220001005', 'Motorola Moto E14', '656-101-2005', 'FAC-DEMO-2026-05'],
            ['359011220001006', 'Samsung Galaxy A15', '656-101-2006', 'FAC-DEMO-2026-06'],
        ];
        $insEq = $pdo->prepare("INSERT INTO ceps_equipos_consigna (serie_imei, marca_modelo, numero_linea, planta_id, referencia_factura, device_token, estatus, es_demo) VALUES (?, ?, ?, ?, ?, ?, 'Activo', 1)");
        $demoEquipos = [];
        foreach ($eqSpecs as $idx => $spec) {
            $pl = $targetPlants[$idx] ?? ($plantas[0] ?? null);
            $pid = $pl ? (int) $pl['id'] : null;
            $tok = 'DEMO-CONSIGNA-' . str_pad((string) ($idx + 1), 2, '0', STR_PAD_LEFT);
            $insEq->execute([$spec[0], $spec[1], $spec[2], $pid, $spec[3], $tok]);
            $demoEquipos[] = ['id' => (int) $pdo->lastInsertId(), 'serie' => $spec[0], 'planta_id' => $pid];
        }

        $emps = $pdo->query("
            SELECT e.id, e.numero_empleado, e.folio_rh, e.nombre_completo, e.planta_base_id, e.turno,
                   COALESCE(p.codigo_planta, '') AS planta_codigo, COALESCE(p.nombre, '') AS planta_nombre,
                   COALESCE(pu.nombre, 'Oficial') AS puesto_nombre
            FROM ceps_empleados e
            LEFT JOIN ceps_plantas p ON p.id = e.planta_base_id
            LEFT JOIN ceps_puestos pu ON pu.id = e.puesto_id
            WHERE COALESCE(e.estatus, 'Activo') = 'Activo' AND COALESCE(e.activo, 1) = 1
            ORDER BY e.id ASC
        ")->fetchAll();

        $baseMonday = (new \DateTimeImmutable())->setISODate($anio, $semanaInicial, 1);

        usort($emps, static function ($a, $b) {
            $aOtros = str_contains(strtoupper($a['planta_codigo'] . ' ' . $a['planta_nombre']), 'OTROS') ? 0 : 1;
            $bOtros = str_contains(strtoupper($b['planta_codigo'] . ' ' . $b['planta_nombre']), 'OTROS') ? 0 : 1;
            return $aOtros <=> $bOtros ?: ((int) $a['id'] <=> (int) $b['id']);
        });
        $sinManifiestoEmps = array_slice($emps, 0, min(5, count($emps)));
        $sinManifIds = array_column($sinManifiestoEmps, 'id');

        $insManif = $pdo->prepare("
            INSERT INTO ceps_manifiestos_lft (empleado_id, equipo_id, equipo_serie, planta_id, latitud, longitud, firma_base64, hash_integridad, firmado_at, es_demo)
            VALUES (?, ?, ?, ?, 31.690400, -106.424500, ?, ?, ?, 1)
            ON DUPLICATE KEY UPDATE equipo_id = VALUES(equipo_id), equipo_serie = VALUES(equipo_serie), hash_integridad = VALUES(hash_integridad), firmado_at = VALUES(firmado_at), es_demo = 1
        ");
        $manifCount = 0;
        $firstMondayStr = $baseMonday->format('Y-m-d');
        foreach ($emps as $idx => $e) {
            if (in_array($e['id'], $sinManifIds, true)) {
                continue;
            }
            $eq = $demoEquipos[$idx % count($demoEquipos)];
            $firmadoAt = $firstMondayStr . ' 06:25:00';
            $hash = hash('sha256', "DEMO|{$e['id']}|{$eq['serie']}|{$firmadoAt}");
            $insManif->execute([(int) $e['id'], $eq['id'], $eq['serie'], $e['planta_base_id'] ?: $eq['planta_id'], self::DEMO_SIG_PNG, $hash, $firmadoAt]);
            $manifCount++;
        }

        usort($emps, static fn ($a, $b) => ((int) $a['id'] <=> (int) $b['id']));

        $suffixFor = static function (string $puesto): string {
            $u = mb_strtoupper($puesto, 'UTF-8');
            if (str_contains($u, 'JEFE') || str_contains($u, 'JG')) return 'JG';
            if (str_contains($u, 'SUPERVISOR')) return 'S';
            if (str_contains($u, 'MONITOR') || str_contains($u, 'M')) return 'M';
            if (str_contains($u, 'K9')) return 'K9';
            return 'Oficial';
        };

        $insChec = $pdo->prepare("
            INSERT INTO ceps_checadas
            (empleado_id, es_cubre_descanso, nombre_externo, planta_base_id, planta_cubierta_id, tipo_evento, turno, fecha_operativa, hora_registro, metodo_escaneo, latitud, longitud, codigo_desglose, puesto_cubierto_sufijo, ajuste_puesto, incidencia_codigo, es_festivo_lft, permiso_minutos, horas_laboradas_min, notas, es_contingencia, contingencia_motivo, registrado_por_usuario_id, registrado_por_nombre, es_demo)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
        ");

        $insExc = $pdo->prepare("
            INSERT INTO ceps_sabana_excepciones (empleado_id, fecha, codigo_excepcion, observaciones, descuento_nomina, aplica_facturacion, registrado_por, es_demo)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1)
            ON DUPLICATE KEY UPDATE codigo_excepcion = VALUES(codigo_excepcion), observaciones = VALUES(observaciones), es_demo = 1
        ");

        $jornadasCount = 0;
        $permisosCount = 0;
        $cubreCount = 0;
        $contingenciaCount = 0;
        $vaciosCount = 0;
        $incidenciasCount = 0;
        $ajustesVpaVdaCount = 0;
        $alertas58 = 0;
        $excedidos59 = 0;

        $excCycle = ['F', 'V', 'I', 'P', 'B', 'C', 'S', 'PP', 'PD', 'PN', 'PM'];
        $contMotivos = ['Celular sin pila', 'Sin señal o datos', 'Relevo de emergencia'];
        $coverTargets = array_values(array_filter([
            $targetPlants[0],
            $targetPlants[1],
            $targetPlants[2],
            $targetPlants[4],
            $findPlant(['YAZAKI YCC', 'YAZAKI']),
        ]));

        $totalEmps = count($emps);
        $allWeekStartDates = [];

        for ($wIdx = 0; $wIdx < $duracion; $wIdx++) {
            $weekMonday = $baseMonday->modify('+' . ($wIdx * 7) . ' days');
            $weekDates = [];
            for ($d = 0; $d < 7; $d++) {
                $weekDates[] = $weekMonday->modify("+{$d} days")->format('Y-m-d');
            }
            $allWeekStartDates[] = $weekDates[0];

            $excIdx = $wIdx * 3;
            $weekVacios = 0;
            $weekVpa = 0;
            $weekVda = 0;
            $weekCubre = 0;
            $weekCont = 0;
            $weekPerm = 0;

            foreach ($emps as $i => $e) {
                $eid = (int) $e['id'];
                $pBaseId = (int) ($e['planta_base_id'] ?: ($plantas[0]['id'] ?? 1));
                $turno = (stripos((string) ($e['turno'] ?? ''), 'noct') !== false) ? 'Nocturno' : 'Matutino';
                $sufBase = $suffixFor((string) $e['puesto_nombre']);
                $plUpper = mb_strtoupper($e['planta_codigo'] . ' ' . $e['planta_nombre'], 'UTF-8');
                $isApoyo = str_contains($plUpper, 'APOYO') || str_contains($plUpper, 'OTROS') || str_contains($plUpper, 'CEPS');
                $isBrpOrAxial = str_contains($plUpper, 'BRP 1') || str_contains($plUpper, 'AXIAL');

                $rotIdx = $totalEmps > 0 ? (($i + $wIdx * 7) % $totalEmps) : $i;
                if ($rotIdx < 10) {
                    $workDays = ($rotIdx % 2 === 0) ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4];
                    $alertas58++;
                    $excedidos59++;
                } elseif ($rotIdx < 20) {
                    $workDays = [0, 1, 2, 3, 4];
                } else {
                    $workDays = ($wIdx % 2 === 0) ? [0, 1, 2, 3] : [1, 2, 3, 4];
                }

                foreach ($workDays as $dIdx) {
                    $fecha = $weekDates[$dIdx];
                    $nextFecha = date('Y-m-d', strtotime($fecha . ' +1 day'));
                    $esFestivoLft = isset($festivosMap[$fecha]) ? 1 : 0;

                    $pCubId = $pBaseId;
                    $isCubre = 0;
                    if ($isApoyo && $weekCubre < 8 && !empty($coverTargets) && $dIdx === (($wIdx + 2) % 4)) {
                        $tgt = $coverTargets[$weekCubre % count($coverTargets)];
                        if ($tgt) {
                            $pCubId = (int) $tgt['id'];
                            $isCubre = 1;
                            $weekCubre++;
                            $cubreCount++;
                        }
                    }

                    $plRow = $plantaById[$pCubId] ?? ($plantas[0] ?? []);
                    $codTurno = $turno === 'Nocturno'
                        ? (string) (($plRow['codigo_nocturno'] ?? '') !== '' ? $plRow['codigo_nocturno'] : ($plRow['codigo_planta'] ?? 'P1'))
                        : (string) (($plRow['codigo_matutino'] ?? '') !== '' ? $plRow['codigo_matutino'] : ($plRow['codigo_planta'] ?? 'P1'));

                    $suf = $sufBase;
                    $ajustePuesto = '';
                    if ($sufBase === 'Oficial' && $weekVpa < 4 && $dIdx === 1) {
                        $suf = 'JG';
                        $ajustePuesto = 'VPA';
                        $weekVpa++;
                        $ajustesVpaVdaCount++;
                    } elseif (in_array($sufBase, ['JG', 'S'], true) && $weekVda < 4 && $dIdx === 2) {
                        $suf = 'Oficial';
                        $ajustePuesto = 'VDA';
                        $weekVda++;
                        $ajustesVpaVdaCount++;
                    }

                    $desglose = $codTurno . $suf;

                    $inc = 'A';
                    if ($rotIdx < 6 && $dIdx === 4) {
                        $inc = 'DT';
                    } elseif ($rotIdx >= 6 && $rotIdx < 10 && $dIdx === 5) {
                        $inc = '/';
                    }

                    $hasPerm = ($weekPerm < 6 && $dIdx === 1) || ($rotIdx >= 10 && $rotIdx < 20 && $dIdx === 4);
                    $permMin = $hasPerm ? (($rotIdx % 2 === 0) ? 20 : 30) : 0;
                    $shiftMin = ($rotIdx >= 10 && $rotIdx < 20 && $dIdx === 4) ? 450 : (720 - $permMin);
                    if ($hasPerm) {
                        $weekPerm++;
                        $permisosCount++;
                    }

                    $isCont = ($weekCont < 4 && $dIdx === 0 && $rotIdx >= 20);
                    $contMotivo = $isCont ? $contMotivos[$weekCont % count($contMotivos)] : null;
                    if ($isCont) {
                        $weekCont++;
                        $contingenciaCount++;
                    }

                    $entTs = $turno === 'Nocturno' ? "{$fecha} 18:30:00" : "{$fecha} 06:30:00";
                    $comTs = $turno === 'Nocturno' ? "{$fecha} 23:00:00" : "{$fecha} 12:00:00";
                    $salTs = $turno === 'Nocturno' ? "{$nextFecha} 06:30:00" : "{$fecha} 18:30:00";
                    $regId = $isCont ? (int) $actor['id'] : null;
                    $regNom = $isCont ? (string) ($actor['nombre_completo'] ?? 'Administrador') : null;

                    $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'ENTRADA', $turno, $fecha, $entTs, 'QR', 31.6904, -106.4245, $desglose, $suf, $ajustePuesto, $inc, $esFestivoLft, 0, 0, 'Demo multi-semana', $isCont ? 1 : 0, $contMotivo, $regId, $regNom]);
                    $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'COMIDA', $turno, $fecha, $comTs, 'QR', 31.6904, -106.4245, $desglose, $suf, $ajustePuesto, $inc, $esFestivoLft, 0, 0, 'Comida 30 min', 0, null, null, null]);

                    if ($hasPerm) {
                        $pOut = $turno === 'Nocturno' ? "{$fecha} 21:00:00" : "{$fecha} 09:00:00";
                        $pIn = $turno === 'Nocturno' ? ($permMin === 20 ? "{$fecha} 21:20:00" : "{$fecha} 21:30:00") : ($permMin === 20 ? "{$fecha} 09:20:00" : "{$fecha} 09:30:00");
                        $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'SALIDA_PERMISO', $turno, $fecha, $pOut, 'QR', 31.6904, -106.4245, $desglose, $suf, $ajustePuesto, $inc, $esFestivoLft, 0, 0, 'Permiso en turno', 0, null, null, null]);
                        $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'ENTRADA_PERMISO', $turno, $fecha, $pIn, 'QR', 31.6904, -106.4245, $desglose, $suf, $ajustePuesto, $inc, $esFestivoLft, $permMin, 0, 'Regreso permiso', 0, null, null, null]);
                    }

                    $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'SALIDA', $turno, $fecha, $salTs, 'QR', 31.6904, -106.4245, $desglose, $suf, $ajustePuesto, $inc, $esFestivoLft, 0, $shiftMin, 'Cierre jornada demo', $isCont ? 1 : 0, $contMotivo, $regId, $regNom]);
                    $jornadasCount++;
                }

                for ($dIdx = 0; $dIdx < 7; $dIdx++) {
                    if (in_array($dIdx, $workDays, true)) {
                        continue;
                    }
                    if ($isBrpOrAxial && $weekVacios < 8 && $dIdx === 6) {
                        $weekVacios++;
                        $vaciosCount++;
                        continue;
                    }

                    $code = 'D';
                    if ($isApoyo && $dIdx === 5 && $rotIdx < 26) {
                        $code = 'C';
                    } elseif ($dIdx === 5 || $dIdx === 6) {
                        if ($rotIdx % 5 === ($wIdx % 5) && $excIdx < (count($excCycle) * 4)) {
                            $cand = $excCycle[$excIdx % count($excCycle)];
                            if ($cand !== 'C' || $isApoyo) {
                                $code = $cand;
                            }
                            $excIdx++;
                        }
                    }

                    $descNom = in_array($code, ['F', 'S', 'B'], true) ? 1 : 0;
                    $insExc->execute([$eid, $weekDates[$dIdx], $code, 'Excepción demo S' . ($semanaInicial + $wIdx), $descNom, 0, (string) ($actor['nombre_completo'] ?? 'Admin')]);
                    $incidenciasCount++;
                }
            }
        }

        $rondinesCount = 0;
        try {
            $circuitos = $pdo->query("SELECT id, total_checkpoints FROM ceps_rondines_circuitos WHERE activo = 1 ORDER BY id ASC")->fetchAll();
            if (!empty($circuitos)) {
                $insRec = $pdo->prepare("
                    INSERT INTO ceps_rondines_recorridos
                    (circuito_id, supervisor_nombre, fecha_inicio, fecha_fin, semaforo, puntos_completados, puntos_totales, duracion_minutos, retrasos_count, saltos_count, es_demo)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                ");
                $insLec = $pdo->prepare("
                    INSERT INTO ceps_rondines_lecturas
                    (recorrido_id, checkpoint_id, leido_en, metodo, latitud, longitud, tramo_minutos, fuera_secuencia, motivo_manual, es_demo)
                    VALUES (?, ?, ?, ?, 31.690400, -106.424500, ?, ?, ?, 1)
                ");
                $chkQuery = $pdo->prepare("SELECT id, orden, tolerancia_min FROM ceps_rondines_checkpoints WHERE circuito_id = ? ORDER BY orden ASC");

                $patrolSpecs = [
                    ['VERDE',    'Supervisor Demo Norte',    0, '21:00:00'],
                    ['AMARILLO', 'Supervisor Demo Sur',      0, '23:30:00'],
                    ['ROJO',     'Jefe Grupo Demo Nocturno', 1, '02:15:00'],
                    ['VERDE',    'Supervisor Demo Este',     min(1, count($allWeekStartDates) - 1), '22:00:00'],
                    ['AMARILLO', 'Supervisor Demo Oeste',    min(2, count($allWeekStartDates) - 1), '01:00:00'],
                    ['ROJO',     'Jefe Grupo Demo Guardia',  min(3, count($allWeekStartDates) - 1), '03:30:00'],
                    ['VERDE',    'Supervisor Demo Turno 1',  min(2, count($allWeekStartDates) - 1), '14:00:00'],
                    ['AMARILLO', 'Supervisor Demo Turno 2',  min(3, count($allWeekStartDates) - 1), '16:30:00'],
                ];
                $numPatrols = ($duracion === 4) ? 8 : 6;

                for ($pIdx = 0; $pIdx < $numPatrols; $pIdx++) {
                    [$sem, $supNom, $wPick, $hStart] = $patrolSpecs[$pIdx];
                    $circ = $circuitos[$pIdx % count($circuitos)];
                    $cid = (int) $circ['id'];
                    $chkQuery->execute([$cid]);
                    $chks = $chkQuery->fetchAll();
                    if (empty($chks)) {
                        continue;
                    }
                    $totChks = count($chks);
                    $dayStr = $allWeekStartDates[$wPick] ?? $firstMondayStr;
                    $startDt = new \DateTimeImmutable("{$dayStr} {$hStart}");

                    $retrasos = 0;
                    $saltos = 0;
                    $scanChks = $chks;
                    if ($sem === 'ROJO') {
                        $scanChks = array_values(array_filter($chks, static fn ($c, $k) => $k < $totChks - 3 && $k !== 2, ARRAY_FILTER_USE_BOTH));
                        $saltos = max(1, $totChks - count($scanChks));
                    }

                    $curDt = $startDt;
                    $totalDur = 0;
                    $lecturasBuf = [];
                    foreach ($scanChks as $k => $chk) {
                        $tol = max(5, (int) ($chk['tolerancia_min'] ?? 15));
                        $tramo = ($k === 0) ? 0 : min($tol - 2, 6);
                        $fueraSeq = 0;
                        $metodo = 'QR';
                        $motivoManual = null;
                        if ($sem === 'AMARILLO' && $k > 0 && ($k % 5 === 0) && $retrasos < 3) {
                            $tramo = $tol + 7;
                            $retrasos++;
                        } elseif ($sem === 'ROJO' && $k === 3) {
                            $fueraSeq = 1;
                            $metodo = 'MANUAL';
                            $motivoManual = 'Etiqueta QR dañada en caseta';
                        }
                        $curDt = $curDt->modify("+{$tramo} minutes");
                        $totalDur += $tramo;
                        $lecturasBuf[] = [(int) $chk['id'], $curDt->format('Y-m-d H:i:s'), $metodo, $tramo, $fueraSeq, $motivoManual];
                    }

                    $insRec->execute([$cid, $supNom, $startDt->format('Y-m-d H:i:s'), $curDt->format('Y-m-d H:i:s'), $sem, count($lecturasBuf), $totChks, $totalDur, $retrasos, $saltos]);
                    $recId = (int) $pdo->lastInsertId();
                    foreach ($lecturasBuf as $lb) {
                        $insLec->execute([$recId, $lb[0], $lb[1], $lb[2], $lb[3], $lb[4], $lb[5]]);
                    }
                    $rondinesCount++;
                }
            }
        } catch (\Throwable $e) {
        }

        return [
            'status' => 'ok',
            'resumen' => [
                'semanas_cargadas' => $duracion,
                'semana_inicial' => $semanaInicial,
                'anio' => $anio,
                'empleados_activos' => $totalEmps,
                'jornadas' => $jornadasCount,
                'incidencias_y_vacios' => $incidenciasCount + $vaciosCount,
                'vacios_pendientes' => $vaciosCount,
                'ajustes_vpa_vda' => $ajustesVpaVdaCount,
                'equipos_consigna' => count($demoEquipos),
                'manifiestos_firmados' => $manifCount,
                'sin_manifiesto' => count($sinManifIds),
                'permisos_en_turno' => $permisosCount,
                'cubre_descansos' => $cubreCount,
                'contingencias' => $contingenciaCount,
                'alertas_58h' => $alertas58,
                'excedidos_59h' => $excedidos59,
                'recorridos_rondines' => $rondinesCount,
            ],
        ];
    }
}
