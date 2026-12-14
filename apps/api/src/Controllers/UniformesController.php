<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;

class UniformesController
{
    public static function catalogo(): array
    {
        $pdo = Database::conn();
        $prendas = $pdo->query('SELECT * FROM ceps_uniformes_catalogo WHERE activo = 1 ORDER BY categoria, nombre, talla')->fetchAll();
        $movimientos = $pdo->query('SELECT m.*, u.sku, u.nombre AS prenda_nombre, u.talla FROM ceps_uniformes_movimientos m JOIN ceps_uniformes_catalogo u ON u.id = m.uniforme_id ORDER BY m.created_at DESC LIMIT 150')->fetchAll();
        return ['status' => 'ok', 'prendas' => $prendas, 'movimientos' => $movimientos];
    }

    public static function registrarMovimiento(): array
    {
        $pdo = Database::conn();
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $uniformeId = (int) ($data['uniforme_id'] ?? 0);
        $tipo = in_array($data['tipo'] ?? 'SALIDA_GUARDIA', ['ENTRADA_PROVEEDOR', 'SALIDA_GUARDIA', 'AJUSTE'], true) ? $data['tipo'] : 'SALIDA_GUARDIA';
        $cantidad = max(1, (int) ($data['cantidad'] ?? 1));

        $uStmt = $pdo->prepare('SELECT * FROM ceps_uniformes_catalogo WHERE id = ?');
        $uStmt->execute([$uniformeId]);
        $prenda = $uStmt->fetch();
        if (! $prenda) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Prenda no encontrada.'];
        }
        if ($tipo === 'SALIDA_GUARDIA' && (int) $prenda['stock_actual'] < $cantidad) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Stock insuficiente para esta entrega.'];
        }

        $pdo->prepare("INSERT INTO ceps_uniformes_movimientos (uniforme_id, tipo, cantidad, empleado_id, guardia_nombre, proveedor, referencia, estatus) VALUES (?,?,?,?,?,?,?,'PENDIENTE_FIRMA')")
            ->execute([
                $uniformeId,
                $tipo,
                $cantidad,
                ! empty($data['empleado_id']) ? (int) $data['empleado_id'] : null,
                trim((string) ($data['guardia_nombre'] ?? '')) ?: null,
                trim((string) ($data['proveedor'] ?? '')) ?: null,
                trim((string) ($data['referencia'] ?? '')) ?: null,
            ]);

        return ['status' => 'ok', 'id' => (int) $pdo->lastInsertId()];
    }

    public static function autorizarMovimiento(): array
    {
        $pdo = Database::conn();
        $data = json_decode(file_get_contents('php://input') ?: '[]', true) ?: $_POST;
        $movId = (int) ($data['movimiento_id'] ?? 0);
        $gerente = trim((string) ($data['autorizado_por'] ?? 'Gerencia CEPS'));
        $accion = ($data['accion'] ?? 'AUTORIZADO') === 'RECHAZADO' ? 'RECHAZADO' : 'AUTORIZADO';

        $mStmt = $pdo->prepare('SELECT * FROM ceps_uniformes_movimientos WHERE id = ?');
        $mStmt->execute([$movId]);
        $mov = $mStmt->fetch();
        if (! $mov || $mov['estatus'] !== 'PENDIENTE_FIRMA') {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Movimiento no encontrado o ya procesado.'];
        }

        $firmaHash = hash('sha256', $movId . '|' . $gerente . '|' . date('c'));
        $pdo->beginTransaction();
        $pdo->prepare('UPDATE ceps_uniformes_movimientos SET estatus = ?, autorizado_por = ?, firma_digital_hash = ? WHERE id = ?')
            ->execute([$accion, $gerente, $firmaHash, $movId]);

        if ($accion === 'AUTORIZADO') {
            $delta = $mov['tipo'] === 'ENTRADA_PROVEEDOR' ? (int) $mov['cantidad'] : -((int) $mov['cantidad']);
            $pdo->prepare('UPDATE ceps_uniformes_catalogo SET stock_actual = GREATEST(0, stock_actual + ?) WHERE id = ?')
                ->execute([$delta, $mov['uniforme_id']]);
        }
        $pdo->commit();

        return ['status' => 'ok', 'estatus' => $accion, 'firma_digital_hash' => $firmaHash];
    }
}
