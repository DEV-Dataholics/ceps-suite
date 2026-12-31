<?php

declare(strict_types=1);

namespace CepsSuite\Controllers;

use CepsSuite\Database;
use CepsSuite\XlsxBuilder;
use PDO;

final class ReportesStpsController
{
    private static function jsonOut(array $payload, int $status = 200): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($payload, JSON_UNESCAPED_UNICODE);
        exit;
    }

    private static function getPerfilFromActor(array $actor): string
    {
        $raw = trim((string) ($actor['perfil'] ?? ''));
        $map = [
            'Administrador' => 'ADMIN',
            'ADMIN' => 'ADMIN',
            'Nóminas y Cumplimiento STPS' => 'NOMINAS_STPS',
            'Nominas y Cumplimiento STPS' => 'NOMINAS_STPS',
            'NOMINAS_STPS' => 'NOMINAS_STPS',
            'Recursos Humanos' => 'RECURSOS_HUMANOS',
            'RECURSOS_HUMANOS' => 'RECURSOS_HUMANOS',
            'Jefe de Grupo / Supervisor' => 'SUPERVISOR',
            'SUPERVISOR' => 'SUPERVISOR',
            'Caseta / Guardia' => 'CASETA_GUARDIA',
            'Solo Lectura' => 'SOLO_LECTURA',
            'SOLO_LECTURA' => 'SOLO_LECTURA',
            'CASETA_GUARDIA' => 'CASETA_GUARDIA',
        ];
        if (isset($map[$raw])) {
            return $map[$raw];
        }
        $upper = strtoupper($raw);
        if (str_contains($upper, 'NOMINA') || str_contains($upper, 'STPS')) {
            return 'NOMINAS_STPS';
        }
        if (str_contains($upper, 'RECURSOS') || str_contains($upper, 'RRHH')) {
            return 'RECURSOS_HUMANOS';
        }
        if (str_contains($upper, 'ADMIN')) {
            return 'ADMIN';
        }
        return $upper ?: 'UNKNOWN';
    }

    private static function requireReporte1Role(array $actor): string
    {
        $p = self::getPerfilFromActor($actor);
        if (! in_array($p, ['RECURSOS_HUMANOS', 'NOMINAS_STPS', 'SOLO_LECTURA', 'ADMIN'], true)) {
            self::jsonOut(['ok' => false, 'error' => 'Acceso denegado: perfil de sesión sin permisos para Reporte 1 STPS'], 403);
        }
        return $p;
    }

    private static function requireReporte2Role(array $actor): string
    {
        $p = self::getPerfilFromActor($actor);
        if (! in_array($p, ['NOMINAS_STPS', 'ADMIN'], true)) {
            self::jsonOut(['ok' => false, 'error' => 'Acceso denegado: Reporte 2 exclusivo para Nóminas STPS y Administrador'], 403);
        }
        return $p;
    }

    private static function ensureTables(PDO $pdo): void
    {
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS ceps_manifiestos_lft (
                id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                empleado_id INT UNSIGNED NOT NULL,
                equipo_consigna_id INT UNSIGNED NULL,
                equipo_nombre VARCHAR(120) NULL,
                firmado_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                codigo_verificacion VARCHAR(64) NOT NULL,
                version_documento VARCHAR(32) NOT NULL DEFAULT 'LFT-2027-V1',
                KEY idx_manif_emp (empleado_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");

        foreach ([
            'serie_imei' => "ALTER TABLE ceps_equipos_consigna ADD COLUMN serie_imei VARCHAR(80) NULL",
            'modelo' => "ALTER TABLE ceps_equipos_consigna ADD COLUMN modelo VARCHAR(80) NULL",
            'linea_telefonica' => "ALTER TABLE ceps_equipos_consigna ADD COLUMN linea_telefonica VARCHAR(40) NULL",
            'referencia_factura' => "ALTER TABLE ceps_equipos_consigna ADD COLUMN referencia_factura VARCHAR(80) NULL",
        ] as $col => $ddl) {
            try {
                $chk = $pdo->query("SHOW COLUMNS FROM ceps_equipos_consigna LIKE '{$col}'")->fetch();
                if (! $chk) {
                    $pdo->exec($ddl);
                }
            } catch (\Throwable $e) {
                // Ignore if column already exists or table differs
            }
        }
    }

    private static function resolveDateRange(): array
    {
        $semana = (int) ($_GET['semana'] ?? date('W'));
        $anio = (int) ($_GET['anio'] ?? date('o'));
        $fi = trim((string) ($_GET['fecha_inicio'] ?? ''));
        $ff = trim((string) ($_GET['fecha_fin'] ?? ''));

        if ($fi !== '' && $ff !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $fi) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $ff)) {
            return [$fi, $ff, $semana, $anio];
        }

        $dt = new \DateTime();
        $maxWeeks = (int) (new \DateTime("{$anio}-12-28"))->format('W');
        $dt->setISODate($anio, max(1, min($maxWeeks, $semana)), 1);
        $inicio = $dt->format('Y-m-d');
        $dt->modify('+6 days');
        $fin = $dt->format('Y-m-d');
        return [$inicio, $fin, $semana, $anio];
    }

    private static function buildWhere(array &$params): string
    {
        $where = [];
        if (! empty($_GET['zona_id'])) {
            $where[] = 'p.zona_id = ?';
            $params[] = (int) $_GET['zona_id'];
        }
        if (! empty($_GET['planta_id'])) {
            $where[] = 'COALESCE(c.planta_cubierta_id, e.planta_base_id) = ?';
            $params[] = (int) $_GET['planta_id'];
        }
        return $where ? (' AND ' . implode(' AND ', $where)) : '';
    }

    private static function formatMinutes(int $min): string
    {
        $h = intdiv(max(0, $min), 60);
        $m = max(0, $min) % 60;
        return sprintf('%d:%02d', $h, $m);
    }

    private static function computeReporte1Data(PDO $pdo): array
    {
        self::ensureTables($pdo);
        [$inicio, $fin, $semana, $anio] = self::resolveDateRange();

        $params = [$inicio, $fin];
        $extraWhere = self::buildWhere($params);

        $sql = "
            SELECT
                c.id,
                c.empleado_id,
                e.folio_rh,
                e.nombre_completo,
                pb.codigo_planta AS punto_base_codigo,
                pb.nombre AS punto_base,
                pc.codigo_planta AS planta_codigo,
                pc.nombre AS planta_nombre,
                c.fecha_operativa,
                c.turno,
                c.tipo_evento,
                c.hora_registro,
                c.codigo_desglose,
                c.incidencia_codigo,
                c.es_festivo_lft,
                c.permiso_minutos,
                c.horas_laboradas_min,
                c.notas
            FROM ceps_checadas c
            JOIN ceps_empleados e ON e.id = c.empleado_id
            LEFT JOIN ceps_plantas pb ON pb.id = e.planta_base_id
            LEFT JOIN ceps_plantas pc ON pc.id = COALESCE(c.planta_cubierta_id, e.planta_base_id)
            LEFT JOIN ceps_plantas p ON p.id = COALESCE(c.planta_cubierta_id, e.planta_base_id)
            WHERE c.fecha_operativa BETWEEN ? AND ?
            {$extraWhere}
            ORDER BY e.nombre_completo ASC, c.fecha_operativa ASC, c.hora_registro ASC
        ";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $empleadosMap = [];
        foreach ($rows as $r) {
            $eid = (int) $r['empleado_id'];
            if (! isset($empleadosMap[$eid])) {
                $empleadosMap[$eid] = [
                    'empleado_id' => $eid,
                    'folio_rh' => (string) ($r['folio_rh'] ?? ''),
                    'nombre_completo' => (string) ($r['nombre_completo'] ?? ''),
                    'punto_base' => trim((string) ($r['punto_base_codigo'] ?? '') . ' ' . (string) ($r['punto_base'] ?? '')),
                    'jornadas_map' => [],
                    'total_min' => 0,
                    'festivo_min' => 0,
                ];
            }

            $jKey = $r['fecha_operativa'] . '|' . ($r['turno'] ?? 'Matutino') . '|' . ($r['planta_codigo'] ?? '');
            if (! isset($empleadosMap[$eid]['jornadas_map'][$jKey])) {
                $empleadosMap[$eid]['jornadas_map'][$jKey] = [
                    'fecha' => $r['fecha_operativa'],
                    'planta' => trim((string) ($r['planta_codigo'] ?? '') . ' - ' . (string) ($r['planta_nombre'] ?? '')),
                    'turno' => (string) ($r['turno'] ?? 'Matutino'),
                    'entrada' => '',
                    'comida_inicio' => '',
                    'comida_fin' => '',
                    'comida_30_min' => '30 min',
                    'permisos_min' => 0,
                    'salida' => '',
                    'horas_min' => 0,
                    'es_festivo_lft' => false,
                    'incidencia_codigo' => (string) ($r['incidencia_codigo'] ?? 'A'),
                    'codigo_desglose' => (string) ($r['codigo_desglose'] ?? ''),
                ];
            }

            $j =& $empleadosMap[$eid]['jornadas_map'][$jKey];
            $hora = substr((string) $r['hora_registro'], 11, 5) ?: (string) $r['hora_registro'];
            $tipo = strtoupper((string) $r['tipo_evento']);
            if ($tipo === 'ENTRADA' && $j['entrada'] === '') {
                $j['entrada'] = $hora;
            } elseif ($tipo === 'COMIDA_INICIO') {
                $j['comida_inicio'] = $hora;
            } elseif ($tipo === 'COMIDA_FIN') {
                $j['comida_fin'] = $hora;
            } elseif ($tipo === 'SALIDA') {
                $j['salida'] = $hora;
            }

            if ($j['comida_inicio'] !== '' || $j['comida_fin'] !== '') {
                $j['comida_30_min'] = trim($j['comida_inicio'] . ' - ' . $j['comida_fin'], ' -') . ' (30 min)';
            }

            $j['permisos_min'] += (int) ($r['permiso_minutos'] ?? 0);
            $hMin = (int) ($r['horas_laboradas_min'] ?? 0);
            if ($hMin > 0) {
                $j['horas_min'] += $hMin;
                $empleadosMap[$eid]['total_min'] += $hMin;
                if ((int) ($r['es_festivo_lft'] ?? 0) === 1) {
                    $empleadosMap[$eid]['festivo_min'] += $hMin;
                    $j['es_festivo_lft'] = true;
                }
            }
            unset($j);
        }

        $empleados = [];
        foreach ($empleadosMap as $emp) {
            $jornadas = array_values($emp['jornadas_map']);
            foreach ($jornadas as &$j) {
                if ($j['horas_min'] === 0 && $j['entrada'] !== '') {
                    $j['horas_min'] = 480;
                    $emp['total_min'] += 480;
                }
                $j['horas_formato'] = self::formatMinutes((int) $j['horas_min']);
            }
            unset($j);

            $totalMin = (int) $emp['total_min'];
            $festMin = (int) $emp['festivo_min'];
            $noFestMin = max(0, $totalMin - $festMin);
            $ordMin = min(48 * 60, $noFestMin);
            $adicMin = max(0, $noFestMin - 48 * 60);

            $empleados[] = [
                'empleado_id' => $emp['empleado_id'],
                'folio_rh' => $emp['folio_rh'],
                'nombre_completo' => $emp['nombre_completo'],
                'punto_base' => $emp['punto_base'],
                'jornadas' => $jornadas,
                'horas_ordinarias_min' => $ordMin,
                'horas_ordinarias' => self::formatMinutes($ordMin),
                'horas_festivo_lft_min' => $festMin,
                'horas_festivo_lft' => self::formatMinutes($festMin),
                'horas_adicionales_min' => $adicMin,
                'horas_adicionales' => self::formatMinutes($adicMin),
                'horas_totales_min' => $totalMin,
                'horas_totales' => self::formatMinutes($totalMin),
            ];
        }

        // Anexo A: Equipos Móviles en Consigna Activos (filtrado estricto por planta / zona)
        $anexoAParams = [];
        $anexoAWhere = "WHERE UPPER(COALESCE(ec.estatus, 'Activo')) = 'ACTIVO'";
        if (! empty($_GET['planta_id'])) {
            $anexoAWhere .= " AND ec.planta_id = ?";
            $anexoAParams[] = (int) $_GET['planta_id'];
        } elseif (! empty($_GET['zona_id'])) {
            $anexoAWhere .= " AND p.zona_id = ?";
            $anexoAParams[] = (int) $_GET['zona_id'];
        }
        $anexoAStmt = $pdo->prepare("
            SELECT ec.*, CONCAT(COALESCE(p.codigo_planta, ''), ' - ', COALESCE(p.nombre, '')) AS planta_asignada
            FROM ceps_equipos_consigna ec
            LEFT JOIN ceps_plantas p ON p.id = ec.planta_id
            {$anexoAWhere}
            ORDER BY p.codigo_planta ASC, ec.id ASC
        ");
        $anexoAStmt->execute($anexoAParams);
        $anexoARaw = $anexoAStmt->fetchAll();
        $anexoA = [];
        foreach ($anexoARaw as $a) {
            $modelo = trim((string) ($a['marca_modelo'] ?? $a['modelo'] ?? $a['nombre_equipo'] ?? ''));
            $serie = trim((string) ($a['serie_imei'] ?? $a['device_token'] ?? ('EQ-' . $a['id'])));
            $linea = trim((string) ($a['numero_linea'] ?? $a['linea_telefonica'] ?? ''));
            $factura = trim((string) ($a['referencia_factura'] ?? ''));
            $planta = trim((string) ($a['planta_asignada'] ?? ''), " -");
            $anexoA[] = [
                'id' => (int) $a['id'],
                'serie_imei' => $serie,
                'modelo' => $modelo !== '' ? $modelo : 'Sin modelo registrado',
                'linea_telefonica' => $linea !== '' ? $linea : 'N/A',
                'planta_asignada' => $planta !== '' ? $planta : 'Sin asignar',
                'referencia_factura' => $factura !== '' ? $factura : 'N/A',
                'nombre_equipo' => $modelo !== '' ? $modelo : 'Equipo Consigna',
                'device_token' => (string) ($a['device_token'] ?? $serie),
            ];
        }

        // Anexo B: Relación de Manifiestos Legales LFT Firmados (filtrado estricto por planta / zona)
        $empIdsPeriodo = array_keys($empleadosMap);
        $anexoBParams = [];
        $anexoBWhere = "WHERE 1=1";
        if (! empty($_GET['planta_id'])) {
            $pidFilter = (int) $_GET['planta_id'];
            if (! empty($empIdsPeriodo)) {
                $inPh = implode(',', array_fill(0, count($empIdsPeriodo), '?'));
                $anexoBWhere .= " AND (m.empleado_id IN ({$inPh}) OR COALESCE(m.planta_id, e.planta_base_id) = ?)";
                foreach ($empIdsPeriodo as $eidItem) {
                    $anexoBParams[] = (int) $eidItem;
                }
                $anexoBParams[] = $pidFilter;
            } else {
                $anexoBWhere .= " AND COALESCE(m.planta_id, e.planta_base_id) = ?";
                $anexoBParams[] = $pidFilter;
            }
        } elseif (! empty($_GET['zona_id'])) {
            $zidFilter = (int) $_GET['zona_id'];
            if (! empty($empIdsPeriodo)) {
                $inPh = implode(',', array_fill(0, count($empIdsPeriodo), '?'));
                $anexoBWhere .= " AND (m.empleado_id IN ({$inPh}) OR pz.zona_id = ?)";
                foreach ($empIdsPeriodo as $eidItem) {
                    $anexoBParams[] = (int) $eidItem;
                }
                $anexoBParams[] = $zidFilter;
            } else {
                $anexoBWhere .= " AND pz.zona_id = ?";
                $anexoBParams[] = $zidFilter;
            }
        }
        $anexoBStmt = $pdo->prepare("
            SELECT m.*, e.numero_empleado, e.folio_rh, e.nombre_completo AS trabajador,
                   pz.nombre AS planta_nombre,
                   eq.serie_imei AS eq_serie_imei, eq.marca_modelo AS eq_marca_modelo
            FROM ceps_manifiestos_lft m
            JOIN ceps_empleados e ON e.id = m.empleado_id
            LEFT JOIN ceps_plantas pz ON pz.id = COALESCE(m.planta_id, e.planta_base_id)
            LEFT JOIN ceps_equipos_consigna eq ON eq.id = m.equipo_id
            {$anexoBWhere}
            ORDER BY m.id DESC
        ");
        $anexoBStmt->execute($anexoBParams);
        $anexoBRaw = $anexoBStmt->fetchAll();

        $plantaLabel = 'Todas las Plantas';
        if (! empty($_GET['planta_id'])) {
            $plStmt = $pdo->prepare("SELECT codigo_planta, nombre FROM ceps_plantas WHERE id = ? LIMIT 1");
            $plStmt->execute([(int) $_GET['planta_id']]);
            if ($plInfo = $plStmt->fetch()) {
                $plantaLabel = trim((string) ($plInfo['codigo_planta'] ?? '') . ' - ' . (string) ($plInfo['nombre'] ?? ''), ' -');
            }
        } elseif (! empty($_GET['zona_id'])) {
            $zStmt = $pdo->prepare("SELECT nombre FROM ceps_zonas WHERE id = ? LIMIT 1");
            $zStmt->execute([(int) $_GET['zona_id']]);
            if ($zNom = $zStmt->fetchColumn()) {
                $plantaLabel = 'Zona: ' . (string) $zNom;
            }
        }
        $anexoB = [];
        foreach ($anexoBRaw as $b) {
            $identificador = trim((string) ($b['numero_empleado'] ?? ''));
            if ($identificador === '') {
                $identificador = trim((string) ($b['folio_rh'] ?? ''));
            }
            $eqSerie = trim((string) ($b['equipo_serie'] ?? $b['eq_serie_imei'] ?? ''));
            $eqMarca = trim((string) ($b['eq_marca_modelo'] ?? ''));
            $eqDesc = trim($eqSerie . ($eqMarca !== '' ? " ({$eqMarca})" : ''));
            if ($eqDesc === '') {
                $eqDesc = trim((string) ($b['equipo_consigna'] ?? $b['equipo_nombre'] ?? 'Dispositivo en Consigna'));
            }
            $hash = trim((string) ($b['hash_integridad'] ?? $b['codigo_verificacion'] ?? $b['hash_verificacion'] ?? ''));
            if ($hash === '') {
                $hash = 'LFT-' . $b['id'];
            }
            $anexoB[] = [
                'id' => (int) $b['id'],
                'folio_rh' => $identificador,
                'trabajador' => (string) ($b['trabajador'] ?? ''),
                'firmado_at' => (string) ($b['firmado_at'] ?? $b['created_at'] ?? ''),
                'equipo_consigna' => $eqDesc,
                'codigo_verificacion' => $hash,
                'version_documento' => (string) ($b['version_documento'] ?? 'LFT-2027-V1'),
            ];
        }

        return [
            'periodo' => [
                'semana' => $semana,
                'anio' => $anio,
                'fecha_inicio' => $inicio,
                'fecha_fin' => $fin,
                'planta_label' => $plantaLabel,
            ],
            'total_registros' => count($rows),
            'total_empleados' => count($empleados),
            'empleados' => $empleados,
            'anexo_a' => $anexoA,
            'anexo_b' => $anexoB,
        ];
    }

    private static function computeReporte2Data(PDO $pdo): array
    {
        $r1 = self::computeReporte1Data($pdo);
        $limiteMin = 59 * 60; // 3540 min = 59:00h
        $excedidos = [];

        foreach ($r1['empleados'] as $emp) {
            if ($emp['horas_totales_min'] <= $limiteMin) {
                continue;
            }

            $acumMin = 0;
            $turnosExcedentes = [];
            foreach ($emp['jornadas'] as $j) {
                $jMin = (int) $j['horas_min'];
                $prevAcum = $acumMin;
                $acumMin += $jMin;
                if ($acumMin > $limiteMin) {
                    $post59Min = $prevAcum >= $limiteMin ? $jMin : ($acumMin - $limiteMin);
                    $inc = strtoupper((string) $j['incidencia_codigo']);
                    $tipoExc = 'Excedente (>59h)';
                    if ($inc === 'DT') {
                        $tipoExc = 'Descanso Trabajado (DT)';
                    } elseif ($inc === '/') {
                        $tipoExc = 'Doblete (/)';
                    }
                    $turnosExcedentes[] = [
                        'fecha' => $j['fecha'],
                        'planta_cubierta' => $j['planta'],
                        'clave_desglose' => $j['codigo_desglose'] !== '' ? $j['codigo_desglose'] : $inc,
                        'tipo_excedente' => $tipoExc,
                        'incidencia_codigo' => $inc,
                        'horas_turno' => self::formatMinutes($jMin),
                        'horas_post_59' => self::formatMinutes($post59Min),
                    ];
                }
            }

            $excMin = $emp['horas_totales_min'] - $limiteMin;
            $excedidos[] = [
                'empleado_id' => $emp['empleado_id'],
                'folio_rh' => $emp['folio_rh'],
                'nombre_completo' => $emp['nombre_completo'],
                'punto_base' => $emp['punto_base'],
                'total_horas_reales_min' => $emp['horas_totales_min'],
                'total_horas_reales' => $emp['horas_totales'],
                'horas_excedentes_59_min' => $excMin,
                'horas_excedentes_59' => self::formatMinutes($excMin),
                'turnos_excedentes' => $turnosExcedentes,
            ];
        }

        return [
            'periodo' => $r1['periodo'],
            'total_excedidos' => count($excedidos),
            'empleados' => $excedidos,
        ];
    }

    public static function reporte1(array $actor): void
    {
        self::requireReporte1Role($actor);
        $data = self::computeReporte1Data(Database::conn());
        self::jsonOut(['ok' => true, 'data' => $data]);
    }

    public static function reporte2(array $actor): void
    {
        self::requireReporte2Role($actor);
        $data = self::computeReporte2Data(Database::conn());
        self::jsonOut(['ok' => true, 'data' => $data]);
    }

    public static function exportExcel(array $actor): void
    {
        $tipo = strtolower(trim((string) ($_GET['tipo'] ?? 'reporte1')));
        $pdo = Database::conn();

        if ($tipo === 'reporte2') {
            self::requireReporte2Role($actor);
            $data = self::computeReporte2Data($pdo);
            $resumenRows = [[
                'A' => 'No. Empleado / Folio RH',
                'B' => 'Nombre Completo',
                'C' => 'Punto Base',
                'D' => 'Total Horas Reales Semana',
                'E' => 'Horas Excedentes (>59h)',
                'F' => 'Turnos Posteriores a Hora 59',
            ]];
            $desgloseRows = [[
                'A' => 'Folio RH',
                'B' => 'Nombre Completo',
                'C' => 'Fecha',
                'D' => 'Planta Cubierta',
                'E' => 'Clave de Desglose',
                'F' => 'Tipo (DT / Doblete / Excedente)',
                'G' => 'Horas Turno',
                'H' => 'Horas Post-59h',
            ]];

            foreach ($data['empleados'] as $e) {
                $resumenRows[] = [
                    'A' => $e['folio_rh'],
                    'B' => $e['nombre_completo'],
                    'C' => $e['punto_base'],
                    'D' => $e['total_horas_reales'],
                    'E' => $e['horas_excedentes_59'],
                    'F' => (string) count($e['turnos_excedentes']),
                ];
                foreach ($e['turnos_excedentes'] as $t) {
                    $desgloseRows[] = [
                        'A' => $e['folio_rh'],
                        'B' => $e['nombre_completo'],
                        'C' => $t['fecha'],
                        'D' => $t['planta_cubierta'],
                        'E' => $t['clave_desglose'],
                        'F' => $t['tipo_excedente'],
                        'G' => $t['horas_turno'],
                        'H' => $t['horas_post_59'],
                    ];
                }
            }

            $bin = XlsxBuilder::buildBinary([
                ['name' => 'RESUMEN EXCEDENTES 59H', 'rows' => $resumenRows],
                ['name' => 'DESGLOSE TURNOS POST 59H', 'rows' => $desgloseRows],
            ]);
            $fname = 'CEPS_Reporte2_Excedentes59h_Sem' . $data['periodo']['semana'] . '_' . $data['periodo']['anio'] . '.xlsx';
        } else {
            self::requireReporte1Role($actor);
            $data = self::computeReporte1Data($pdo);
            $r1Rows = [[
                'A' => 'Folio RH',
                'B' => 'Nombre Completo',
                'C' => 'Punto Base',
                'D' => 'Fecha',
                'E' => 'Planta',
                'F' => 'Turno',
                'G' => 'Entrada',
                'H' => 'Comida 30 min',
                'I' => 'Permisos (min)',
                'J' => 'Salida',
                'K' => 'Horas Jornada',
                'L' => 'Horas Ordinarias Sem',
                'M' => 'Horas Festivo LFT Sem',
                'N' => 'Horas Adicionales Sem',
            ]];
            foreach ($data['empleados'] as $e) {
                foreach ($e['jornadas'] as $j) {
                    $r1Rows[] = [
                        'A' => $e['folio_rh'],
                        'B' => $e['nombre_completo'],
                        'C' => $e['punto_base'],
                        'D' => $j['fecha'],
                        'E' => $j['planta'],
                        'F' => $j['turno'],
                        'G' => $j['entrada'],
                        'H' => $j['comida_30_min'],
                        'I' => (string) $j['permisos_min'],
                        'J' => $j['salida'],
                        'K' => $j['horas_formato'],
                        'L' => $e['horas_ordinarias'],
                        'M' => $e['horas_festivo_lft'],
                        'N' => $e['horas_adicionales'],
                    ];
                }
            }

            $anexoARows = [[
                'A' => 'Serie / IMEI',
                'B' => 'Modelo',
                'C' => 'Línea',
                'D' => 'Planta Asignada',
                'E' => 'Referencia Factura',
            ]];
            foreach ($data['anexo_a'] as $a) {
                $anexoARows[] = [
                    'A' => (string) $a['serie_imei'],
                    'B' => (string) $a['modelo'],
                    'C' => (string) $a['linea_telefonica'],
                    'D' => (string) $a['planta_asignada'],
                    'E' => (string) $a['referencia_factura'],
                ];
            }

            $anexoBRows = [[
                'A' => 'Folio RH',
                'B' => 'Trabajador',
                'C' => 'Fecha y Hora Firma',
                'D' => 'Equipo en Consigna',
                'E' => 'Código Verificación Integridad',
            ]];
            foreach ($data['anexo_b'] as $b) {
                $anexoBRows[] = [
                    'A' => (string) $b['folio_rh'],
                    'B' => (string) $b['trabajador'],
                    'C' => (string) $b['firmado_at'],
                    'D' => (string) $b['equipo_consigna'],
                    'E' => (string) $b['codigo_verificacion'],
                ];
            }

            $bin = XlsxBuilder::buildBinary([
                ['name' => 'REPORTE 1 BITACORA LFT', 'rows' => $r1Rows],
                ['name' => 'ANEXO A EQUIPOS CONSIGNA', 'rows' => $anexoARows],
                ['name' => 'ANEXO B MANIFIESTOS LFT', 'rows' => $anexoBRows],
            ]);
            $fname = 'CEPS_Reporte1_Oficial_STPS_Sem' . $data['periodo']['semana'] . '_' . $data['periodo']['anio'] . '.xlsx';
        }

        while (ob_get_level() > 0) { ob_end_clean(); }
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="' . $fname . '"');
        header('Content-Length: ' . strlen($bin));
        header('Cache-Control: no-store, no-cache, must-revalidate');
        echo $bin;
        exit;
    }
}
