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

        foreach (['ceps_checadas', 'ceps_sabana_excepciones', 'ceps_equipos_consigna', 'ceps_manifiestos_lft'] as $tbl) {
            try {
                $chk = $pdo->query("SHOW COLUMNS FROM {$tbl} LIKE 'es_demo'")->fetch();
                if (! $chk) {
                    $pdo->exec("ALTER TABLE {$tbl} ADD COLUMN es_demo TINYINT(1) NOT NULL DEFAULT 0");
                }
            } catch (\Throwable $e) {
                // Ignore if table doesn't exist yet
            }
        }
    }

    private static function deleteDemoRows(PDO $pdo): array
    {
        $counts = [];
        foreach (['ceps_manifiestos_lft', 'ceps_equipos_consigna', 'ceps_checadas', 'ceps_sabana_excepciones'] as $tbl) {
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
            'message' => 'Datos de demostración eliminados. Catálogos, cuentas y padrón real intactos.',
        ];
    }

    public static function cargar(array $actor): array
    {
        self::requireAdmin($actor);
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $semana = max(1, min(52, (int) ($raw['semana'] ?? date('W'))));
        $anio = (int) ($raw['anio'] ?? date('o'));

        $pdo = Database::conn();
        self::ensureDemoColumns($pdo);

        // Clean any prior demo rows first
        self::deleteDemoRows($pdo);

        $dt = new \DateTime();
        $dt->setISODate($anio, $semana, 1);
        $weekDates = [];
        for ($i = 0; $i < 7; $i++) {
            $weekDates[] = $dt->format('Y-m-d');
            $dt->modify('+1 day');
        }

        // Load active plants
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

        // 1. Insert 6 active demo equipos en consigna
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

        // Load active employees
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

        // 2. Signed Manifiestos LFT (leave 5 active employees unsigned, prioritizing OTROS)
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
        foreach ($emps as $idx => $e) {
            if (in_array($e['id'], $sinManifIds, true)) {
                continue;
            }
            $eq = $demoEquipos[$idx % count($demoEquipos)];
            $firmadoAt = $weekDates[0] . ' 06:25:00';
            $hash = hash('sha256', "DEMO|{$e['id']}|{$eq['serie']}|{$firmadoAt}");
            $insManif->execute([(int) $e['id'], $eq['id'], $eq['serie'], $e['planta_base_id'] ?: $eq['planta_id'], self::DEMO_SIG_PNG, $hash, $firmadoAt]);
            $manifCount++;
        }

        // Re-sort by id for shift distribution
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
            (empleado_id, es_cubre_descanso, nombre_externo, planta_base_id, planta_cubierta_id, tipo_evento, turno, fecha_operativa, hora_registro, metodo_escaneo, latitud, longitud, codigo_desglose, puesto_cubierto_sufijo, incidencia_codigo, es_festivo_lft, permiso_minutos, horas_laboradas_min, notas, es_contingencia, contingencia_motivo, registrado_por_usuario_id, registrado_por_nombre, es_demo)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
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
        $alertas58 = 0;
        $excedidos59 = 0;

        $excCycle = ['F', 'V', 'I', 'P', 'B', 'S', 'PP', 'PD', 'PN', 'PM'];
        $excIdx = 0;
        $contMotivos = ['Celular sin pila', 'Sin señal o datos', 'Relevo de emergencia'];
        $coverTargets = array_filter([$targetPlants[0], $targetPlants[1], $targetPlants[2], $targetPlants[4], $findPlant(['YAZAKI YCC', 'YAZAKI'])]);
        $coverTargets = array_values($coverTargets);

        $totalEmps = count($emps);
        foreach ($emps as $i => $e) {
            $eid = (int) $e['id'];
            $pBaseId = (int) ($e['planta_base_id'] ?: ($plantas[0]['id'] ?? 1));
            $turno = (stripos((string) ($e['turno'] ?? ''), 'noct') !== false) ? 'Nocturno' : 'Matutino';
            $suf = $suffixFor((string) $e['puesto_nombre']);
            $plUpper = mb_strtoupper($e['planta_codigo'] . ' ' . $e['planta_nombre'], 'UTF-8');
            $isApoyo = str_contains($plUpper, 'APOYO') || str_contains($plUpper, 'OTROS') || str_contains($plUpper, 'CEPS');
            $isBrpOrAxial = str_contains($plUpper, 'BRP 1') || str_contains($plUpper, 'AXIAL');

            // Determine target shifts for traffic light distribution:
            // First 12 -> 60h-72h (5-6 days, >59h)
            // Next 10 -> 54h-57.5h (5 days with perms or 4.5d)
            // Remaining -> 48h (4 days)
            if ($i < 12) {
                $workDays = ($i % 2 === 0) ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4];
                $alertas58++;
                $excedidos59++;
            } elseif ($i < 22) {
                $workDays = [0, 1, 2, 3, 4]; // 5 * 11.5h = 57.5h or 4*12+9h
            } else {
                $workDays = [0, 1, 2, 3];
            }

            foreach ($workDays as $dIdx) {
                $fecha = $weekDates[$dIdx];
                $nextFecha = date('Y-m-d', strtotime($fecha . ' +1 day'));
                $pCubId = $pBaseId;
                $isCubre = 0;

                if ($isApoyo && $cubreCount < 12 && ! empty($coverTargets) && $dIdx === 2) {
                    $tgt = $coverTargets[$cubreCount % count($coverTargets)];
                    if ((int) $tgt['id'] !== $pBaseId) {
                        $pCubId = (int) $tgt['id'];
                        $isCubre = 1;
                        $cubreCount++;
                    }
                }

                $plRow = $plantaById[$pCubId] ?? ($plantas[0] ?? []);
                $baseCode = $turno === 'Nocturno'
                    ? ((string) ($plRow['codigo_nocturno'] ?? '') ?: (string) ($plRow['codigo_planta'] ?? 'N'))
                    : ((string) ($plRow['codigo_matutino'] ?? '') ?: (string) ($plRow['codigo_planta'] ?? 'M'));
                $desglose = trim("{$baseCode} {$suf}");

                $inc = 'A';
                if ($i < 12 && $dIdx === 4) {
                    $inc = 'DT';
                } elseif ($i < 12 && $dIdx === 5) {
                    $inc = '/';
                }

                $hasPerm = ($permisosCount < 10 && $dIdx === 1) || ($i >= 12 && $i < 22 && $dIdx === 4);
                $permMin = $hasPerm ? (($i % 2 === 0) ? 20 : 30) : 0;
                $shiftMin = ($i >= 12 && $i < 22 && $dIdx === 4) ? 450 : (720 - $permMin);
                if ($hasPerm) {
                    $permisosCount++;
                }

                $isCont = ($contingenciaCount < 6 && $dIdx === 0 && $i >= 22);
                $contMotivo = $isCont ? $contMotivos[$contingenciaCount % count($contMotivos)] : null;
                if ($isCont) {
                    $contingenciaCount++;
                }

                $entTs = $turno === 'Nocturno' ? "{$fecha} 18:30:00" : "{$fecha} 06:30:00";
                $comTs = $turno === 'Nocturno' ? "{$fecha} 23:00:00" : "{$fecha} 12:00:00";
                $salTs = $turno === 'Nocturno' ? "{$nextFecha} 06:30:00" : "{$fecha} 18:30:00";
                $regId = $isCont ? (int) $actor['id'] : null;
                $regNom = $isCont ? (string) ($actor['nombre_completo'] ?? 'Administrador') : null;

                $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'ENTRADA', $turno, $fecha, $entTs, 'QR', 31.6904, -106.4245, $desglose, $suf, $inc, 0, 0, 0, 'Demo realista', $isCont ? 1 : 0, $contMotivo, $regId, $regNom]);
                $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'COMIDA', $turno, $fecha, $comTs, 'QR', 31.6904, -106.4245, $desglose, $suf, $inc, 0, 0, 0, 'Comida 30 min', 0, null, null, null]);

                if ($hasPerm) {
                    $pOut = $turno === 'Nocturno' ? "{$fecha} 21:00:00" : "{$fecha} 09:00:00";
                    $pIn = $turno === 'Nocturno' ? ($permMin === 20 ? "{$fecha} 21:20:00" : "{$fecha} 21:30:00") : ($permMin === 20 ? "{$fecha} 09:20:00" : "{$fecha} 09:30:00");
                    $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'SALIDA_PERMISO', $turno, $fecha, $pOut, 'QR', 31.6904, -106.4245, $desglose, $suf, $inc, 0, 0, 0, 'Permiso en turno', 0, null, null, null]);
                    $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'ENTRADA_PERMISO', $turno, $fecha, $pIn, 'QR', 31.6904, -106.4245, $desglose, $suf, $inc, 0, $permMin, 0, 'Regreso permiso', 0, null, null, null]);
                }

                $insChec->execute([$eid, $isCubre, null, $pBaseId, $pCubId, 'SALIDA', $turno, $fecha, $salTs, 'QR', 31.6904, -106.4245, $desglose, $suf, $inc, 0, 0, $shiftMin, 'Cierre jornada demo', $isCont ? 1 : 0, $contMotivo, $regId, $regNom]);
                $jornadasCount++;
            }

            // Fill non-worked days with exceptions, leaving 18 Vacío cells in BRP 1 / AXIAL
            for ($dIdx = 0; $dIdx < 7; $dIdx++) {
                if (in_array($dIdx, $workDays, true)) {
                    continue;
                }
                if ($isBrpOrAxial && $vaciosCount < 18 && $dIdx === 6) {
                    $vaciosCount++;
                    continue; // Intentionally leave Vacío
                }

                $code = 'D';
                if ($isApoyo && $dIdx === 5 && $i < 26) {
                    $code = 'C'; // Convenio only for Grupo de Apoyo
                } elseif ($dIdx === 4 && $excIdx < count($excCycle)) {
                    $code = $excCycle[$excIdx++];
                }

                $descNom = in_array($code, ['F', 'S', 'B'], true) ? 1 : 0;
                $insExc->execute([$eid, $weekDates[$dIdx], $code, 'Excepción demo realista', $descNom, 0, (string) ($actor['nombre_completo'] ?? 'Admin')]);
            }
        }

        return [
            'status' => 'ok',
            'resumen' => [
                'semana' => $semana,
                'anio' => $anio,
                'empleados_activos' => $totalEmps,
                'jornadas' => $jornadasCount,
                'equipos_consigna' => count($demoEquipos),
                'manifiestos_firmados' => $manifCount,
                'sin_manifiesto' => count($sinManifIds),
                'permisos_en_turno' => $permisosCount,
                'cubre_descansos' => $cubreCount,
                'contingencias' => $contingenciaCount,
                'alertas_58h' => $alertas58,
                'excedidos_59h' => $excedidos59,
                'vacios_pendientes' => $vaciosCount,
            ],
        ];
    }
}
