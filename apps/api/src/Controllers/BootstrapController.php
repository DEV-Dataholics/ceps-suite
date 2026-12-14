<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;

class BootstrapController
{
    public static function health(): array
    {
        $pdo = Database::conn();
        $plantas = (int) $pdo->query('SELECT COUNT(*) FROM ceps_plantas')->fetchColumn();
        $incidencias = (int) $pdo->query('SELECT COUNT(*) FROM ceps_cat_incidencias')->fetchColumn();
        return [
            'status'      => 'ok',
            'service'     => 'ceps-suite-api',
            'plantas'     => $plantas,
            'incidencias' => $incidencias,
        ];
    }

    public static function catalogos(): array
    {
        $pdo = Database::conn();
        $zonas = $pdo->query('SELECT * FROM ceps_zonas ORDER BY id')->fetchAll();
        $plantas = $pdo->query('SELECT p.*, z.codigo AS zona_codigo, z.nombre AS zona_nombre FROM ceps_plantas p JOIN ceps_zonas z ON z.id = p.zona_id WHERE p.activa = 1 ORDER BY p.id')->fetchAll();
        $puestos = $pdo->query('SELECT * FROM ceps_puestos ORDER BY id')->fetchAll();
        $empleados = $pdo->query('SELECT e.*, p.codigo_sufijo, p.nombre AS puesto_nombre, pl.codigo_planta, pl.nombre AS planta_nombre FROM ceps_empleados e LEFT JOIN ceps_puestos p ON p.id = e.puesto_id LEFT JOIN ceps_plantas pl ON pl.id = e.planta_base_id WHERE e.activo = 1 ORDER BY e.nombre_completo')->fetchAll();
        $incidencias = $pdo->query('SELECT * FROM ceps_cat_incidencias ORDER BY codigo')->fetchAll();
        $festivos = $pdo->query('SELECT * FROM ceps_dias_festivos ORDER BY fecha')->fetchAll();

        return [
            'status'      => 'ok',
            'zonas'       => $zonas,
            'plantas'     => $plantas,
            'puestos'     => $puestos,
            'empleados'   => $empleados,
            'incidencias' => $incidencias,
            'festivos'    => $festivos,
        ];
    }
}
