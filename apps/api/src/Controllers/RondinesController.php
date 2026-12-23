<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;
use PDO;

class RondinesController
{
    private static function ensurePatrolSchema(PDO $pdo): void
    {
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
        } catch (\Throwable $e) {}
    }
    private static function fixDefaultBrpPlanta(PDO $pdo): void
    {
        try {
            $brp = $pdo->query("SELECT id FROM ceps_plantas WHERE UPPER(nombre) = 'BRP 1' OR UPPER(codigo_planta) = 'BRP1' ORDER BY id ASC LIMIT 1")->fetchColumn();
            if ($brp) {
                $pdo->prepare("UPDATE ceps_rondines_circuitos SET planta_id = ? WHERE nombre LIKE '%BRP%Planta 1%' AND planta_id != ?")->execute([(int) $brp, (int) $brp]);
            }
        } catch (\Throwable $e) {}
    }

    public static function circuitos(): array
    {
        $pdo = Database::conn();
        self::fixDefaultBrpPlanta($pdo);
        $incluirInactivos = !empty($_GET['all']);
        $where = $incluirInactivos ? '1=1' : 'c.activo = 1';
        $circuitos = $pdo->query("SELECT c.*, p.codigo_planta, p.nombre AS planta_nombre FROM ceps_rondines_circuitos c JOIN ceps_plantas p ON p.id = c.planta_id WHERE {$where} ORDER BY c.id")->fetchAll();
        foreach ($circuitos as &$c) {
            $stmt = $pdo->prepare('SELECT * FROM ceps_rondines_checkpoints WHERE circuito_id = ? ORDER BY orden ASC');
            $stmt->execute([$c['id']]);
            $c['checkpoints'] = $stmt->fetchAll();
        }
        return ['status' => 'ok', 'data' => $circuitos];
    }

    public static function crearCircuito(?array $actor = null): array
    {
        if ($actor && !in_array($actor['perfil'] ?? '', ['Jefe de Grupo / Supervisor', 'Administrador', 'Nóminas y Cumplimiento STPS'], true)) {
            http_response_code(403);
            return ['status' => 'error', 'message' => 'Acceso denegado para configurar circuitos.'];
        }
        $pdo = Database::conn();
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $plantaId = (int) ($data['planta_id'] ?? 0);
        $nombre = trim((string) ($data['nombre'] ?? ''));
        $custom = is_array($data['checkpoints'] ?? null) ? $data['checkpoints'] : [];
        $total = count($custom) > 0 ? count($custom) : (int) ($data['total_checkpoints'] ?? 0);
        if ($plantaId <= 0 || $nombre === '') {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Selecciona una planta y escribe el nombre del circuito.'];
        }
        if ($total < 30 || $total > 200) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'El circuito debe tener entre 30 y 200 puntos de control activos.'];
        }
        $activo = isset($data['activo']) ? ((int) (bool) $data['activo']) : 1;
        $pdo->prepare('INSERT INTO ceps_rondines_circuitos (planta_id, nombre, total_checkpoints, activo) VALUES (?,?,?,?)')
            ->execute([$plantaId, $nombre, $total, $activo]);
        $circId = (int) $pdo->lastInsertId();
        $chkStmt = $pdo->prepare('INSERT INTO ceps_rondines_checkpoints (circuito_id, orden, codigo_qr_nfc, nombre_punto, tolerancia_min) VALUES (?,?,?,?,?)');
        for ($i = 1; $i <= $total; $i++) {
            $c = $custom[$i - 1] ?? [];
            $ord = (int) ($c['orden'] ?? $i);
            $nom = trim((string) ($c['nombre_punto'] ?? '')) ?: "Punto Control #{$i}";
            $cod = trim((string) ($c['codigo_qr_nfc'] ?? '')) ?: sprintf('CEPS-CHK-%d-%03d', $circId, $i);
            $tol = max(1, (int) ($c['tolerancia_min'] ?? 15));
            $chkStmt->execute([$circId, $ord, $cod, $nom, $tol]);
        }
        return ['status' => 'ok', 'id' => $circId, 'total_checkpoints' => $total];
    }

    public static function actualizarCircuito(array $actor, int $id): array
    {
        if (!in_array($actor['perfil'] ?? '', ['Jefe de Grupo / Supervisor', 'Administrador', 'Nóminas y Cumplimiento STPS'], true)) {
            http_response_code(403);
            return ['status' => 'error', 'message' => 'Acceso denegado para editar circuitos.'];
        }
        $pdo = Database::conn();
        $cur = $pdo->prepare('SELECT * FROM ceps_rondines_circuitos WHERE id = ?');
        $cur->execute([$id]);
        if (!$cur->fetch()) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Circuito no encontrado.'];
        }
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $plantaId = (int) ($data['planta_id'] ?? 0);
        $nombre = trim((string) ($data['nombre'] ?? ''));
        $custom = is_array($data['checkpoints'] ?? null) ? $data['checkpoints'] : [];
        $total = count($custom) > 0 ? count($custom) : (int) ($data['total_checkpoints'] ?? 0);
        if ($plantaId <= 0 || $nombre === '') {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Selecciona una planta y escribe el nombre del circuito.'];
        }
        if ($total < 30 || $total > 200) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'El circuito debe tener entre 30 y 200 puntos de control activos.'];
        }
        $activo = isset($data['activo']) ? ((int) (bool) $data['activo']) : 1;
        $pdo->prepare('UPDATE ceps_rondines_circuitos SET planta_id = ?, nombre = ?, total_checkpoints = ?, activo = ? WHERE id = ?')
            ->execute([$plantaId, $nombre, $total, $activo, $id]);

        if (count($custom) > 0) {
            $pdo->prepare('DELETE FROM ceps_rondines_checkpoints WHERE circuito_id = ?')->execute([$id]);
            $chkStmt = $pdo->prepare('INSERT INTO ceps_rondines_checkpoints (circuito_id, orden, codigo_qr_nfc, nombre_punto, tolerancia_min) VALUES (?,?,?,?,?)');
            for ($i = 1; $i <= $total; $i++) {
                $c = $custom[$i - 1] ?? [];
                $ord = (int) ($c['orden'] ?? $i);
                $nom = trim((string) ($c['nombre_punto'] ?? '')) ?: "Punto Control #{$i}";
                $cod = trim((string) ($c['codigo_qr_nfc'] ?? '')) ?: sprintf('CEPS-CHK-%d-%03d', $id, $i);
                $tol = max(1, (int) ($c['tolerancia_min'] ?? 15));
                $chkStmt->execute([$id, $ord, $cod, $nom, $tol]);
            }
        }
        return ['status' => 'ok', 'id' => $id, 'total_checkpoints' => $total];
    }

    public static function recorridos(): array
    {
        $pdo = Database::conn();
        self::ensurePatrolSchema($pdo);
        $rows = $pdo->query("SELECT r.*, c.nombre AS circuito_nombre, p.nombre AS planta_nombre FROM ceps_rondines_recorridos r JOIN ceps_rondines_circuitos c ON c.id = r.circuito_id JOIN ceps_plantas p ON p.id = c.planta_id ORDER BY r.fecha_inicio DESC LIMIT 100")->fetchAll();
        $lecStmt = $pdo->prepare("SELECT l.*, ch.orden, ch.nombre_punto, ch.codigo_qr_nfc, ch.tolerancia_min FROM ceps_rondines_lecturas l JOIN ceps_rondines_checkpoints ch ON ch.id = l.checkpoint_id WHERE l.recorrido_id = ? ORDER BY l.id ASC");
        $chkStmt = $pdo->prepare("SELECT id, orden, nombre_punto, codigo_qr_nfc, tolerancia_min FROM ceps_rondines_checkpoints WHERE circuito_id = ? ORDER BY orden ASC");
        foreach ($rows as &$r) {
            $lecStmt->execute([(int) $r['id']]);
            $lecturas = $lecStmt->fetchAll(PDO::FETCH_ASSOC);
            $r['lecturas'] = $lecturas;
            $chkStmt->execute([(int) $r['circuito_id']]);
            $allPts = $chkStmt->fetchAll(PDO::FETCH_ASSOC);
            $visitedIds = array_flip(array_map(static fn ($l) => (int) $l['checkpoint_id'], $lecturas));
            $r['puntos_omitidos'] = array_values(array_filter($allPts, static fn ($pt) => !isset($visitedIds[(int) $pt['id']])));
        }
        return ['status' => 'ok', 'data' => $rows];
    }

    public static function iniciar(): array
    {
        $pdo = Database::conn();
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $circId = (int) ($data['circuito_id'] ?? 0);
        $sup = trim((string) ($data['supervisor_nombre'] ?? 'Guardia en Turno'));
        $cStmt = $pdo->prepare('SELECT total_checkpoints FROM ceps_rondines_circuitos WHERE id = ?');
        $cStmt->execute([$circId]);
        $total = (int) $cStmt->fetchColumn();
        if ($total <= 0) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Circuito no encontrado.'];
        }
        $pdo->prepare("INSERT INTO ceps_rondines_recorridos (circuito_id, supervisor_nombre, fecha_inicio, semaforo, puntos_completados, puntos_totales) VALUES (?,?,NOW(),'EN_CURSO',0,?)")
            ->execute([$circId, $sup, $total]);
        return ['status' => 'ok', 'id' => (int) $pdo->lastInsertId(), 'puntos_totales' => $total];
    }

    public static function escanear(): array
    {
        $pdo = Database::conn();
        self::ensurePatrolSchema($pdo);
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $recId = (int) ($data['recorrido_id'] ?? 0);
        $codigo = trim((string) ($data['codigo_qr_nfc'] ?? ''));
        $rawMet = strtoupper(trim((string) ($data['metodo'] ?? 'QR')));
        $metodo = in_array($rawMet, ['QR', 'NFC', 'MANUAL'], true) ? $rawMet : 'QR';
        $motivoManual = trim((string) ($data['motivo_manual'] ?? ''));
        if ($metodo === 'MANUAL' && $motivoManual === '') {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'El motivo es obligatorio para captura manual de checkpoint.'];
        }

        $recStmt = $pdo->prepare('SELECT * FROM ceps_rondines_recorridos WHERE id = ?');
        $recStmt->execute([$recId]);
        $rec = $recStmt->fetch();
        if (! $rec) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Recorrido no encontrado.'];
        }
        if (!empty($rec['fecha_fin'])) {
            http_response_code(409);
            return ['status' => 'error', 'message' => 'Este recorrido ya fue finalizado.'];
        }

        $chkStmt = $pdo->prepare('SELECT * FROM ceps_rondines_checkpoints WHERE circuito_id = ? AND codigo_qr_nfc = ?');
        $chkStmt->execute([$rec['circuito_id'], $codigo]);
        $chk = $chkStmt->fetch();
        if (! $chk) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Checkpoint QR/NFC no pertenece a este circuito.'];
        }

        $lastStmt = $pdo->prepare('SELECT l.leido_en, ch.orden FROM ceps_rondines_lecturas l JOIN ceps_rondines_checkpoints ch ON ch.id = l.checkpoint_id WHERE l.recorrido_id = ? ORDER BY l.id DESC LIMIT 1');
        $lastStmt->execute([$recId]);
        $lastLec = $lastStmt->fetch(PDO::FETCH_ASSOC);
        $prevTime = $lastLec ? strtotime((string) $lastLec['leido_en']) : strtotime((string) $rec['fecha_inicio']);
        $tramoMin = max(0, (int) round((time() - $prevTime) / 60));

        $expectedOrden = $lastLec ? ((int) $lastLec['orden'] + 1) : 1;
        $fueraSecuencia = ((int) $chk['orden'] !== $expectedOrden) ? 1 : 0;
        $tolerancia = max(1, (int) ($chk['tolerancia_min'] ?? 15));
        $conRetraso = ($tramoMin > $tolerancia) ? 1 : 0;

        $pdo->prepare('INSERT INTO ceps_rondines_lecturas (recorrido_id, checkpoint_id, leido_en, metodo, latitud, longitud, tramo_minutos, fuera_secuencia, motivo_manual) VALUES (?,?,NOW(),?,?,?,?,?,?)')
            ->execute([$recId, $chk['id'], $metodo, $data['latitud'] ?? null, $data['longitud'] ?? null, $tramoMin, $fueraSecuencia, $motivoManual !== '' ? $motivoManual : null]);

        $cntStmt = $pdo->prepare('SELECT COUNT(DISTINCT checkpoint_id) FROM ceps_rondines_lecturas WHERE recorrido_id = ?');
        $cntStmt->execute([$recId]);
        $completados = (int) $cntStmt->fetchColumn();

        $retrasos = (int) ($rec['retrasos_count'] ?? 0) + $conRetraso;
        $saltos = (int) ($rec['saltos_count'] ?? 0) + $fueraSecuencia;
        $semaforo = 'AMARILLO';
        if ($completados >= (int) $rec['puntos_totales']) {
            $semaforo = ($saltos > 0) ? 'ROJO' : (($retrasos > 0) ? 'AMARILLO' : 'VERDE');
        }
        $pdo->prepare('UPDATE ceps_rondines_recorridos SET puntos_completados = ?, semaforo = ?, retrasos_count = ?, saltos_count = ? WHERE id = ?')
            ->execute([$completados, $semaforo, $retrasos, $saltos, $recId]);

        return [
            'status' => 'ok',
            'puntos_completados' => $completados,
            'puntos_totales' => (int) $rec['puntos_totales'],
            'semaforo' => $semaforo,
            'tramo_minutos' => $tramoMin,
            'fuera_secuencia' => (bool) $fueraSecuencia,
            'orden_leido' => (int) $chk['orden'],
            'nombre_punto' => $chk['nombre_punto'],
        ];
    }

    public static function finalizar(): array
    {
        $pdo = Database::conn();
        self::ensurePatrolSchema($pdo);
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $recId = (int) ($data['recorrido_id'] ?? 0);
        $recStmt = $pdo->prepare('SELECT * FROM ceps_rondines_recorridos WHERE id = ?');
        $recStmt->execute([$recId]);
        $rec = $recStmt->fetch();
        if (! $rec) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Recorrido no encontrado.'];
        }
        if (!empty($rec['fecha_fin'])) {
            http_response_code(409);
            return ['status' => 'error', 'message' => 'Este recorrido ya fue finalizado anteriormente.'];
        }
        $completados = (int) $rec['puntos_completados'];
        $totales = (int) $rec['puntos_totales'];
        $retrasos = (int) ($rec['retrasos_count'] ?? 0);
        $saltos = (int) ($rec['saltos_count'] ?? 0);
        if ($completados < $totales || $saltos > 0) {
            $semaforo = 'ROJO';
        } elseif ($retrasos > 0) {
            $semaforo = 'AMARILLO';
        } else {
            $semaforo = 'VERDE';
        }
        $duracion = max(1, (int) round((time() - strtotime((string) $rec['fecha_inicio'])) / 60));
        $pdo->prepare('UPDATE ceps_rondines_recorridos SET fecha_fin = NOW(), semaforo = ?, duracion_minutos = ? WHERE id = ?')
            ->execute([$semaforo, $duracion, $recId]);
        return ['status' => 'ok', 'semaforo' => $semaforo, 'duracion_minutos' => $duracion];
    }


    public static function exportExcel(array $actor): void
    {
        $pdo = Database::conn();
        self::ensurePatrolSchema($pdo);
        $plantaId = (int) ($_GET['planta_id'] ?? 0);
        $turno = strtoupper(trim((string) ($_GET['turno'] ?? 'TODOS')));
        $fechaIni = trim((string) ($_GET['fecha_inicio'] ?? ''));
        $fechaFin = trim((string) ($_GET['fecha_fin'] ?? ''));

        $where = ['1=1'];
        $params = [];
        if ($plantaId > 0) {
            $where[] = 'c.planta_id = ?';
            $params[] = $plantaId;
        }
        if ($fechaIni !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $fechaIni)) {
            $where[] = 'DATE(r.fecha_inicio) >= ?';
            $params[] = $fechaIni;
        }
        if ($fechaFin !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $fechaFin)) {
            $where[] = 'DATE(r.fecha_inicio) <= ?';
            $params[] = $fechaFin;
        }
        if ($turno === 'MATUTINO') {
            $where[] = 'HOUR(r.fecha_inicio) >= 6 AND HOUR(r.fecha_inicio) < 18';
        } elseif ($turno === 'NOCTURNO') {
            $where[] = '(HOUR(r.fecha_inicio) < 6 OR HOUR(r.fecha_inicio) >= 18)';
        }

        $sql = "SELECT r.*, c.nombre AS circuito_nombre, p.nombre AS planta_nombre FROM ceps_rondines_recorridos r JOIN ceps_rondines_circuitos c ON c.id = r.circuito_id JOIN ceps_plantas p ON p.id = c.planta_id WHERE " . implode(' AND ', $where) . " ORDER BY r.fecha_inicio DESC LIMIT 500";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $recorridos = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $recRows = [[
            'A' => 'ID',
            'B' => 'Fecha Inicio',
            'C' => 'Fecha Fin',
            'D' => 'Planta',
            'E' => 'Circuito',
            'F' => 'Responsable',
            'G' => 'Completados',
            'H' => 'Totales',
            'I' => 'Puntos Omitidos',
            'J' => 'Duración (min)',
            'K' => 'Retrasos',
            'L' => 'Saltos Secuencia',
            'M' => 'Semáforo',
        ]];
        $detRows = [[
            'A' => 'Recorrido ID',
            'B' => 'Planta',
            'C' => 'Circuito',
            'D' => 'Orden',
            'E' => 'Punto / Apostamiento',
            'F' => 'Método',
            'G' => 'Hora Lectura',
            'H' => 'Tiempo Tramo (min)',
            'I' => 'Fuera de Secuencia',
        ]];

        $lecStmt = $pdo->prepare("SELECT l.*, ch.orden, ch.nombre_punto FROM ceps_rondines_lecturas l JOIN ceps_rondines_checkpoints ch ON ch.id = l.checkpoint_id WHERE l.recorrido_id = ? ORDER BY l.id ASC");
        foreach ($recorridos as $r) {
            $omitidos = max(0, (int) $r['puntos_totales'] - (int) $r['puntos_completados']);
            $recRows[] = [
                'A' => (string) $r['id'],
                'B' => (string) $r['fecha_inicio'],
                'C' => (string) ($r['fecha_fin'] ?? ''),
                'D' => (string) $r['planta_nombre'],
                'E' => (string) $r['circuito_nombre'],
                'F' => (string) ($r['supervisor_nombre'] ?? ''),
                'G' => (string) $r['puntos_completados'],
                'H' => (string) $r['puntos_totales'],
                'I' => (string) $omitidos,
                'J' => (string) $r['duracion_minutos'],
                'K' => (string) ($r['retrasos_count'] ?? 0),
                'L' => (string) ($r['saltos_count'] ?? 0),
                'M' => (string) $r['semaforo'],
            ];
            $lecStmt->execute([(int) $r['id']]);
            foreach ($lecStmt->fetchAll(PDO::FETCH_ASSOC) as $l) {
                $detRows[] = [
                    'A' => (string) $r['id'],
                    'B' => (string) $r['planta_nombre'],
                    'C' => (string) $r['circuito_nombre'],
                    'D' => (string) $l['orden'],
                    'E' => (string) $l['nombre_punto'],
                    'F' => (string) $l['metodo'],
                    'G' => (string) $l['leido_en'],
                    'H' => (string) ($l['tramo_minutos'] ?? 0),
                    'I' => !empty($l['fuera_secuencia']) ? 'SÍ' : 'NO',
                ];
            }
        }

        $bin = \CepsSuite\XlsxBuilder::buildBinary([
            ['name' => 'RECORRIDOS RONDINES', 'rows' => $recRows],
            ['name' => 'DETALLE PUNTOS Y TRAMOS', 'rows' => $detRows],
        ]);
        while (ob_get_level() > 0) { ob_end_clean(); }
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="CEPS_Rondines_Cliente_' . date('Y-m-d') . '.xlsx"');
        header('Content-Length: ' . strlen($bin));
        header('Cache-Control: no-store, no-cache, must-revalidate');
        echo $bin;
        exit;
    }
}
