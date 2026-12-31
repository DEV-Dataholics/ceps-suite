<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;
use PDO;

class SabanaController
{
    public static function ensureTable(PDO $pdo): void
    {
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS ceps_sabana_excepciones (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                empleado_id BIGINT UNSIGNED NOT NULL,
                fecha DATE NOT NULL,
                codigo_excepcion VARCHAR(16) NOT NULL,
                observaciones VARCHAR(255) NULL,
                descuento_nomina TINYINT(1) NOT NULL DEFAULT 0,
                aplica_facturacion TINYINT(1) NOT NULL DEFAULT 0,
                registrado_por VARCHAR(140) NOT NULL DEFAULT 'Sistema',
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_sabana_emp_fecha (empleado_id, fecha),
                KEY idx_sabana_fecha (fecha)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ");
    }

    public static function weekBounds(int $anio, int $semana): array
    {
        $dt = new \DateTime();
        $dt->setISODate($anio, max(1, min(53, $semana)), 1);
        $dias = [];
        for ($i = 0; $i < 7; $i++) {
            $dias[] = $dt->format('Y-m-d');
            $dt->modify('+1 day');
        }
        return [$dias[0], $dias[6], $dias];
    }

    public static function index(): array
    {
        $pdo = Database::conn();
        self::ensureTable($pdo);

        $anio = (int) ($_GET['anio'] ?? date('o'));
        $semana = (int) ($_GET['semana'] ?? date('W'));
        $zona = trim((string) ($_GET['zona'] ?? ''));
        $plantaId = (int) ($_GET['planta_id'] ?? 0);
        $modoFiltro = strtoupper(trim((string) ($_GET['modo_filtro'] ?? 'BASE')));

        [$lunes, $domingo, $dias] = self::weekBounds($anio, $semana);

        $sqlEmp = "SELECT e.id, e.numero_empleado, e.folio_rh, e.nombre_completo, e.planta_base_id, e.estatus,
                          p.codigo_sufijo, p.codigo_sufijo AS puesto_base_sufijo, p.nombre AS puesto_nombre,
                          pl.codigo_planta, pl.nombre AS planta_nombre, z.nombre AS zona_nombre
                   FROM ceps_empleados e
                   LEFT JOIN ceps_puestos p ON p.id = e.puesto_id
                   LEFT JOIN ceps_plantas pl ON pl.id = e.planta_base_id
                   LEFT JOIN ceps_zonas z ON z.id = pl.zona_id
                   WHERE (e.activo = 1 OR e.estatus = 'Incapacidad')";
        $params = [];
        if ($zona !== '' && $zona !== 'TODAS') {
            $sqlEmp .= ' AND z.nombre = ?';
            $params[] = $zona;
        }
        if ($plantaId > 0 && $modoFiltro !== 'CUBIERTA') {
            $sqlEmp .= ' AND e.planta_base_id = ?';
            $params[] = $plantaId;
        } elseif ($plantaId > 0 && $modoFiltro === 'CUBIERTA') {
            $sqlEmp .= ' AND EXISTS (SELECT 1 FROM ceps_checadas cc WHERE cc.empleado_id = e.id AND cc.planta_cubierta_id = ? AND cc.fecha_operativa BETWEEN ? AND ?)';
            $params[] = $plantaId;
            $params[] = $lunes;
            $params[] = $domingo;
        }
        $sqlEmp .= ' ORDER BY e.nombre_completo ASC';
        $stEmp = $pdo->prepare($sqlEmp);
        $stEmp->execute($params);
        $empleados = $stEmp->fetchAll();

        $stChec = $pdo->prepare("
            SELECT empleado_id, planta_cubierta_id, fecha_operativa, codigo_desglose, incidencia_codigo, turno, horas_laboradas_min, tipo_evento, hora_registro
            FROM ceps_checadas
            WHERE empleado_id IS NOT NULL AND fecha_operativa BETWEEN ? AND ?
            ORDER BY hora_registro ASC
        ");
        $stChec->execute([$lunes, $domingo]);
        $checadas = $stChec->fetchAll();

        $checMap = [];
        foreach ($checadas as $c) {
            $eid = (int) $c['empleado_id'];
            $f = (string) $c['fecha_operativa'];
            $checMap[$eid][$f][] = $c;
        }

        $stExc = $pdo->prepare("
            SELECT empleado_id, fecha, codigo_excepcion, observaciones, descuento_nomina, aplica_facturacion, registrado_por
            FROM ceps_sabana_excepciones
            WHERE fecha BETWEEN ? AND ?
        ");
        $stExc->execute([$lunes, $domingo]);
        $excMap = [];
        foreach ($stExc->fetchAll() as $ex) {
            $excMap[(int) $ex['empleado_id']][(string) $ex['fecha']] = $ex;
        }

        $filas = [];
        $totalVacios = 0;
        $cntPrev = 0;
        $cntMedia = 0;
        $cntCrit = 0;
        $relevos = [];

        foreach ($empleados as $emp) {
            $eid = (int) $emp['id'];
            $celdas = [];
            $minSemana = 0;
            $vaciosEmp = 0;
            $turnoPred = 'MATUTINO';

            foreach ($dias as $fecha) {
                $listaC = $checMap[$eid][$fecha] ?? [];
                if ($plantaId > 0 && $modoFiltro === 'CUBIERTA') {
                    $listaC = array_values(array_filter($listaC, static fn ($c) => (int) ($c['planta_cubierta_id'] ?? 0) === $plantaId));
                }
                if (! empty($listaC)) {
                    $primera = $listaC[0];
                    $turnoPred = (string) ($primera['turno'] ?: $turnoPred);
                    $cod = (string) ($primera['codigo_desglose'] ?: ($emp['codigo_planta'] ?? 'A'));
                    $inc = (string) ($primera['incidencia_codigo'] ?? 'A');
                    $display = in_array($inc, ['DT', '/'], true) ? "{$inc} {$cod}" : $cod;

                    $minsDia = 0;
                    foreach ($listaC as $ch) {
                        $minsDia += (int) ($ch['horas_laboradas_min'] ?? 0);
                    }
                    // Si hay entrada y salida sin calculo previo, calcular diferencia
                    if ($minsDia === 0 && count($listaC) >= 2) {
                        $t1 = strtotime((string) $listaC[0]['hora_registro']);
                        $t2 = strtotime((string) $listaC[count($listaC) - 1]['hora_registro']);
                        if ($t2 > $t1) {
                            $minsDia = (int) round(($t2 - $t1) / 60);
                        }
                    }
                    $ajusteDia = '';
                    $sufijoDia = (string) ($primera['puesto_cubierto_sufijo'] ?? ($emp['puesto_base_sufijo'] ?? ''));
                    foreach ($listaC as $ch) {
                        $aj = strtoupper(trim((string) ($ch['ajuste_puesto'] ?? '')));
                        if (in_array($aj, ['VPA', 'VDA'], true)) {
                            $ajusteDia = $aj;
                            break;
                        }
                    }
                    $minSemana += $minsDia;
                    $celdas[$fecha] = [
                        'tipo'                   => 'CHECADA',
                        'valor'                  => trim((string) preg_replace('/\s*\bOficial\b/i', '', (string) $display)),
                        'horas'                  => round($minsDia / 60, 2),
                        'detalle'                => "{$inc} · {$turnoPred}",
                        'ajuste_puesto'          => $ajusteDia,
                        'puesto_cubierto_sufijo' => $sufijoDia,
                    ];
                } elseif ($plantaId > 0 && $modoFiltro === 'CUBIERTA') {
                    $celdas[$fecha] = [
                        'tipo'               => 'EXCEPCION',
                        'valor'              => '—',
                        'observaciones'      => 'Sin cobertura en la planta filtrada',
                        'descuento_nomina'   => false,
                        'aplica_facturacion' => false,
                        'registrado_por'     => 'Filtro Cliente',
                    ];
                } elseif (isset($excMap[$eid][$fecha])) {
                    $ex = $excMap[$eid][$fecha];
                    $celdas[$fecha] = [
                        'tipo'               => 'EXCEPCION',
                        'valor'              => $ex['codigo_excepcion'],
                        'observaciones'      => $ex['observaciones'],
                        'descuento_nomina'   => (bool) $ex['descuento_nomina'],
                        'aplica_facturacion' => (bool) $ex['aplica_facturacion'],
                        'registrado_por'     => $ex['registrado_por'],
                    ];
                } elseif (($emp['estatus'] ?? 'Activo') === 'Incapacidad') {
                    $celdas[$fecha] = [
                        'tipo'               => 'EXCEPCION',
                        'valor'              => 'I',
                        'observaciones'      => 'Incapacidad activa (automática)',
                        'descuento_nomina'   => true,
                        'aplica_facturacion' => false,
                        'registrado_por'     => 'Sistema (Padrón)',
                    ];
                } else {
                    $vaciosEmp++;
                    $totalVacios++;
                    $celdas[$fecha] = [
                        'tipo'  => 'VACIO',
                        'valor' => '',
                    ];
                }
            }

            $horasSemana = round($minSemana / 60, 2);
            $alerta = 'NORMAL';
            if ($horasSemana >= 58.0) {
                $alerta = 'CRITICA';
                $cntCrit++;
            } elseif ($horasSemana >= 54.0) {
                $alerta = 'MEDIA';
                $cntMedia++;
            } elseif ($horasSemana >= 48.0) {
                $alerta = 'PREVENTIVO';
                $cntPrev++;
            }

            $puestoNom = strtoupper((string) ($emp['puesto_nombre'] ?? ''));
            $plantaNom = strtoupper((string) ($emp['planta_nombre'] ?? ''));
            if ($horasSemana < 48.0 && (str_contains($puestoNom, 'OTRO') || str_contains($puestoNom, 'CUBRE') || str_contains($plantaNom, 'APOYO') || $emp['planta_base_id'] === null)) {
                $relevos[] = [
                    'id'              => $eid,
                    'numero_empleado' => $emp['numero_empleado'],
                    'nombre_completo' => $emp['nombre_completo'],
                    'puesto_base_sufijo' => $emp['puesto_base_sufijo'] ?? '',
                'horas_semana'    => $horasSemana,
                ];
            }

            $filas[] = [
                'empleado_id'     => $eid,
                'numero_empleado' => $emp['numero_empleado'],
                'folio_rh'        => $emp['folio_rh'],
                'nombre_completo' => $emp['nombre_completo'],
                'planta_base'     => $emp['planta_nombre'] ?: 'Apoyo / Otros',
                'codigo_planta'   => $emp['codigo_planta'] ?: '',
                'zona_nombre'     => $emp['zona_nombre'] ?: 'General',
                'turno'           => $turnoPred,
                'puesto'          => $emp['puesto_nombre'] ?: 'Oficial',
                'celdas'          => $celdas,
                'horas_semana'    => $horasSemana,
                'alerta'          => $alerta,
                'dias_vacios'     => $vaciosEmp,
                'tiempo_extra_h'  => $horasSemana > 48.0 ? round($horasSemana - 48.0, 2) : 0.0,
            ];
        }

        usort($relevos, static fn ($a, $b) => $a['horas_semana'] <=> $b['horas_semana']);

        return [
            'status'       => 'ok',
            'anio'         => $anio,
            'semana'       => $semana,
            'lunes'        => $lunes,
            'domingo'      => $domingo,
            'dias'         => $dias,
            'resumen'      => [
                'dias_vacios_pendientes' => $totalVacios,
                'preventivo_48_53'       => $cntPrev,
                'alerta_media_54_57'     => $cntMedia,
                'alerta_critica_58'      => $cntCrit,
            ],
            'relevos'      => array_slice($relevos, 0, 10),
            'filas'        => $filas,
        ];
    }

    public static function guardarExcepcion(): array
    {
        $pdo = Database::conn();
        self::ensureTable($pdo);
        $raw = json_decode(file_get_contents('php://input') ?: '[]', true);

        $empId = (int) ($raw['empleado_id'] ?? 0);
        $fechaIni = trim((string) ($raw['fecha_inicio'] ?? ($raw['fecha'] ?? '')));
        $fechaFin = trim((string) ($raw['fecha_fin'] ?? $fechaIni));
        $codigo = strtoupper(trim((string) ($raw['codigo_excepcion'] ?? '')));
        $obs = trim((string) ($raw['observaciones'] ?? '')) ?: null;
        $regPor = trim((string) ($raw['registrado_por'] ?? 'Administrador'));

        if ($empId <= 0 || ! preg_match('/^\d{4}-\d{2}-\d{2}$/', $fechaIni)) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'empleado_id y fecha válidos son obligatorios.'];
        }

        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $fechaFin) || $fechaFin < $fechaIni) {
            $fechaFin = $fechaIni;
        }

        $descuentoCodigos = ['F', 'I', 'P', 'B', 'S'];
        $descNom = in_array($codigo, $descuentoCodigos, true) ? 1 : 0;
        $factCodigos = ['D', 'V', 'PP', 'PD', 'PN', 'PM', 'C'];
        $aplicaFact = in_array($codigo, $factCodigos, true) ? 1 : 0;

        $cur = new \DateTime($fechaIni);
        $end = new \DateTime($fechaFin);
        $count = 0;

        while ($cur <= $end && $count < 14) {
            $fStr = $cur->format('Y-m-d');
            if ($codigo === '' || $codigo === 'LIMPIAR') {
                $del = $pdo->prepare('DELETE FROM ceps_sabana_excepciones WHERE empleado_id = ? AND fecha = ?');
                $del->execute([$empId, $fStr]);
            } else {
                $ins = $pdo->prepare("
                    INSERT INTO ceps_sabana_excepciones (empleado_id, fecha, codigo_excepcion, observaciones, descuento_nomina, aplica_facturacion, registrado_por)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE
                        codigo_excepcion = VALUES(codigo_excepcion),
                        observaciones = VALUES(observaciones),
                        descuento_nomina = VALUES(descuento_nomina),
                        aplica_facturacion = VALUES(aplica_facturacion),
                        registrado_por = VALUES(registrado_por)
                ");
                $ins->execute([$empId, $fStr, $codigo, $obs, $descNom, $aplicaFact, $regPor]);
            }
            $cur->modify('+1 day');
            $count++;
        }

        return ['status' => 'ok', 'dias_actualizados' => $count, 'codigo_excepcion' => $codigo];
    }

    public static function asignarDescansos(): array
    {
        $pdo = Database::conn();
        self::ensureTable($pdo);
        $raw = json_decode(file_get_contents('php://input') ?: '[]', true);
        $celdas = $raw['celdas'] ?? [];
        $regPor = trim((string) ($raw['registrado_por'] ?? 'Administrador'));
        $aplicadas = 0;

        $ins = $pdo->prepare("
            INSERT IGNORE INTO ceps_sabana_excepciones (empleado_id, fecha, codigo_excepcion, observaciones, descuento_nomina, aplica_facturacion, registrado_por)
            VALUES (?, ?, 'D', 'Cierre semanal automático', 0, 1, ?)
        ");

        foreach ((array) $celdas as $c) {
            $eid = (int) ($c['empleado_id'] ?? 0);
            $f = (string) ($c['fecha'] ?? '');
            if ($eid > 0 && preg_match('/^\d{4}-\d{2}-\d{2}$/', $f)) {
                $ins->execute([$eid, $f, $regPor]);
                $aplicadas += $ins->rowCount();
            }
        }

        return ['status' => 'ok', 'asignados' => $aplicadas];
    }

    public static function horasSemanaEmpleado(): array
    {
        $pdo = Database::conn();
        $empId = (int) ($_GET['empleado_id'] ?? 0);
        if ($empId <= 0) {
            return ['status' => 'ok', 'horas_semana' => 0];
        }
        [$lunes, $domingo] = self::weekBounds((int) date('o'), (int) date('W'));
        $st = $pdo->prepare("SELECT COALESCE(SUM(horas_laboradas_min), 0) FROM ceps_checadas WHERE empleado_id = ? AND fecha_operativa BETWEEN ? AND ?");
        $st->execute([$empId, $lunes, $domingo]);
        $mins = (int) $st->fetchColumn();
        return [
            'status'       => 'ok',
            'empleado_id'  => $empId,
            'lunes'        => $lunes,
            'domingo'      => $domingo,
            'horas_semana' => round($mins / 60, 2),
        ];
    }


    public static function guardarAjustePuesto(array $actor): array
    {
        if (!in_array($actor['perfil'] ?? '', ['Administrador', 'Nóminas y Cumplimiento STPS', 'Jefe de Grupo / Supervisor'], true)) {
            http_response_code(403);
            return ['status' => 'error', 'message' => 'Acceso denegado para ajustar puesto en Sábana.'];
        }
        ChecadasController::ensureSchema();
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $empId = (int) ($raw['empleado_id'] ?? 0);
        $fecha = trim((string) ($raw['fecha'] ?? ''));
        $sufijo = trim((string) ($raw['puesto_cubierto_sufijo'] ?? ''));
        if (strcasecmp($sufijo, 'Oficial') === 0) { $sufijo = ''; }
        $ajuste = strtoupper(trim((string) ($raw['ajuste_puesto'] ?? '')));
        if ($empId <= 0 || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha) || !in_array($ajuste, ['', 'VPA', 'VDA'], true)) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Parámetros inválidos para ajuste de puesto.'];
        }

        $pdo = Database::conn();
        $stmt = $pdo->prepare("
            SELECT c.id, c.turno, pl.codigo_planta, pl.codigo_matutino, pl.codigo_nocturno
            FROM ceps_checadas c
            JOIN ceps_plantas pl ON pl.id = c.planta_cubierta_id
            WHERE c.empleado_id = ? AND c.fecha_operativa = ?
        ");
        $stmt->execute([$empId, $fecha]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        if (!$rows) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'No se encontraron checadas para esa jornada.'];
        }
        $upd = $pdo->prepare("UPDATE ceps_checadas SET puesto_cubierto_sufijo = ?, ajuste_puesto = ?, codigo_desglose = ? WHERE id = ?");
        foreach ($rows as $r) {
            $base = ($r['turno'] === 'NOCTURNO')
                ? ((string) ($r['codigo_nocturno'] ?: $r['codigo_planta']))
                : ((string) ($r['codigo_matutino'] ?: $r['codigo_planta']));
            $upd->execute([$sufijo, $ajuste, $base . $sufijo, (int) $r['id']]);
        }
        return ['status' => 'ok', 'updated' => count($rows)];
    }
}
