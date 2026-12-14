<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;

class RondinesController
{
    public static function circuitos(): array
    {
        $pdo = Database::conn();
        $circuitos = $pdo->query("SELECT c.*, p.codigo_planta, p.nombre AS planta_nombre FROM ceps_rondines_circuitos c JOIN ceps_plantas p ON p.id = c.planta_id WHERE c.activo = 1 ORDER BY c.id")->fetchAll();
        foreach ($circuitos as &$c) {
            $stmt = $pdo->prepare('SELECT * FROM ceps_rondines_checkpoints WHERE circuito_id = ? ORDER BY orden ASC');
            $stmt->execute([$c['id']]);
            $c['checkpoints'] = $stmt->fetchAll();
        }
        return ['status' => 'ok', 'data' => $circuitos];
    }

    public static function crearCircuito(): array
    {
        $pdo = Database::conn();
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $plantaId = (int) ($data['planta_id'] ?? 0);
        $nombre = trim((string) ($data['nombre'] ?? ''));
        $total = max(30, min(200, (int) ($data['total_checkpoints'] ?? 30)));
        if ($plantaId <= 0 || $nombre === '') {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'planta_id y nombre son obligatorios.'];
        }
        $pdo->prepare('INSERT INTO ceps_rondines_circuitos (planta_id, nombre, total_checkpoints) VALUES (?,?,?)')
            ->execute([$plantaId, $nombre, $total]);
        $circId = (int) $pdo->lastInsertId();
        $chkStmt = $pdo->prepare('INSERT INTO ceps_rondines_checkpoints (circuito_id, orden, codigo_qr_nfc, nombre_punto) VALUES (?,?,?,?)');
        for ($i = 1; $i <= $total; $i++) {
            $chkStmt->execute([$circId, $i, sprintf('CEPS-CHK-%d-%03d', $circId, $i), "Punto Control #{$i}"]);
        }
        return ['status' => 'ok', 'id' => $circId, 'total_checkpoints' => $total];
    }

    public static function recorridos(): array
    {
        $pdo = Database::conn();
        $rows = $pdo->query("SELECT r.*, c.nombre AS circuito_nombre, p.nombre AS planta_nombre FROM ceps_rondines_recorridos r JOIN ceps_rondines_circuitos c ON c.id = r.circuito_id JOIN ceps_plantas p ON p.id = c.planta_id ORDER BY r.fecha_inicio DESC LIMIT 100")->fetchAll();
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
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $recId = (int) ($data['recorrido_id'] ?? 0);
        $codigo = trim((string) ($data['codigo_qr_nfc'] ?? ''));
        $metodo = ($data['metodo'] ?? 'QR') === 'NFC' ? 'NFC' : 'QR';

        $recStmt = $pdo->prepare('SELECT * FROM ceps_rondines_recorridos WHERE id = ?');
        $recStmt->execute([$recId]);
        $rec = $recStmt->fetch();
        if (! $rec) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Recorrido no encontrado.'];
        }

        $chkStmt = $pdo->prepare('SELECT * FROM ceps_rondines_checkpoints WHERE circuito_id = ? AND codigo_qr_nfc = ?');
        $chkStmt->execute([$rec['circuito_id'], $codigo]);
        $chk = $chkStmt->fetch();
        if (! $chk) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Checkpoint QR/NFC no pertenece a este circuito.'];
        }

        $pdo->prepare('INSERT INTO ceps_rondines_lecturas (recorrido_id, checkpoint_id, leido_en, metodo, latitud, longitud) VALUES (?,?,NOW(),?,?,?)')
            ->execute([$recId, $chk['id'], $metodo, $data['latitud'] ?? null, $data['longitud'] ?? null]);

        $cntStmt = $pdo->prepare('SELECT COUNT(DISTINCT checkpoint_id) FROM ceps_rondines_lecturas WHERE recorrido_id = ?');
        $cntStmt->execute([$recId]);
        $completados = (int) $cntStmt->fetchColumn();

        $semaforo = $completados >= (int) $rec['puntos_totales'] ? 'VERDE' : 'EN_CURSO';
        $pdo->prepare('UPDATE ceps_rondines_recorridos SET puntos_completados = ?, semaforo = ? WHERE id = ?')
            ->execute([$completados, $semaforo, $recId]);

        return ['status' => 'ok', 'puntos_completados' => $completados, 'puntos_totales' => (int) $rec['puntos_totales'], 'semaforo' => $semaforo];
    }

    public static function finalizar(): array
    {
        $pdo = Database::conn();
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $recId = (int) ($data['recorrido_id'] ?? 0);
        $recStmt = $pdo->prepare('SELECT * FROM ceps_rondines_recorridos WHERE id = ?');
        $recStmt->execute([$recId]);
        $rec = $recStmt->fetch();
        if (! $rec) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Recorrido no encontrado.'];
        }
        $semaforo = (int) $rec['puntos_completados'] >= (int) $rec['puntos_totales'] ? 'VERDE' : 'ROJO';
        $duracion = max(1, (int) round((time() - strtotime((string) $rec['fecha_inicio'])) / 60));
        $pdo->prepare('UPDATE ceps_rondines_recorridos SET fecha_fin = NOW(), semaforo = ?, duracion_minutos = ? WHERE id = ?')
            ->execute([$semaforo, $duracion, $recId]);
        return ['status' => 'ok', 'semaforo' => $semaforo, 'duracion_minutos' => $duracion];
    }
}
