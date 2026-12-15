<?php

declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once dirname(__DIR__) . '/src/Database.php';
require_once dirname(__DIR__) . '/src/XlsxBuilder.php';
require_once dirname(__DIR__) . '/src/Controllers/BootstrapController.php';
require_once dirname(__DIR__) . '/src/Controllers/ChecadasController.php';
require_once dirname(__DIR__) . '/src/Controllers/SabanaController.php';
require_once dirname(__DIR__) . '/src/Controllers/ReportesStpsController.php';
require_once dirname(__DIR__) . '/src/Controllers/RondinesController.php';
require_once dirname(__DIR__) . '/src/Controllers/UniformesController.php';

$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Normalize /api/v1 prefix
if (str_starts_with($uri, '/api/v1')) {
    $route = substr($uri, 7) ?: '/';
} elseif (str_starts_with($uri, '/api')) {
    $route = substr($uri, 4) ?: '/';
} else {
    $route = $uri;
}

try {
    if ($method === 'GET' && ($route === '/health' || $route === '/')) {
        echo json_encode(\CepsSuite\Controllers\BootstrapController::health(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/catalogos') {
        echo json_encode(\CepsSuite\Controllers\BootstrapController::catalogos(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/checadas/horas-semana') {
        echo json_encode(\CepsSuite\Controllers\SabanaController::horasSemanaEmpleado(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/sabana') {
        echo json_encode(\CepsSuite\Controllers\SabanaController::index(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/sabana/excepcion') {
        echo json_encode(\CepsSuite\Controllers\SabanaController::guardarExcepcion(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/sabana/asignar-descansos') {
        echo json_encode(\CepsSuite\Controllers\SabanaController::asignarDescansos(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/checadas') {
        echo json_encode(\CepsSuite\Controllers\ChecadasController::index(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/checadas') {
        echo json_encode(\CepsSuite\Controllers\ChecadasController::create(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/checadas/export-excel') {
        \CepsSuite\Controllers\ChecadasController::exportExcel();
    }
    if ($method === 'GET' && preg_match('#^/checadas/evidencia/([^/]+)$#', $route, $m)) {
        \CepsSuite\Controllers\ChecadasController::servirEvidencia($m[1]);
    }
    if ($method === 'GET' && $route === '/rondines/circuitos') {
        echo json_encode(\CepsSuite\Controllers\RondinesController::circuitos(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/rondines/circuitos') {
        echo json_encode(\CepsSuite\Controllers\RondinesController::crearCircuito(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/rondines/recorridos') {
        echo json_encode(\CepsSuite\Controllers\RondinesController::recorridos(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/rondines/recorridos/iniciar') {
        echo json_encode(\CepsSuite\Controllers\RondinesController::iniciar(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/rondines/recorridos/escanear') {
        echo json_encode(\CepsSuite\Controllers\RondinesController::escanear(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/rondines/recorridos/finalizar') {
        echo json_encode(\CepsSuite\Controllers\RondinesController::finalizar(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/uniformes/catalogo') {
        echo json_encode(\CepsSuite\Controllers\UniformesController::catalogo(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/uniformes/movimientos') {
        echo json_encode(\CepsSuite\Controllers\UniformesController::registrarMovimiento(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/uniformes/movimientos/autorizar') {
        echo json_encode(\CepsSuite\Controllers\UniformesController::autorizarMovimiento(), JSON_UNESCAPED_UNICODE);
        exit;
    }

    if ($method === 'GET' && $route === '/reportes-stps/reporte1') {
        \CepsSuite\Controllers\ReportesStpsController::reporte1();
    }
    if ($method === 'GET' && $route === '/reportes-stps/reporte2') {
        \CepsSuite\Controllers\ReportesStpsController::reporte2();
    }
    if ($method === 'GET' && $route === '/reportes-stps/export-excel') {
        \CepsSuite\Controllers\ReportesStpsController::exportExcel();
    }

    http_response_code(404);
    echo json_encode(['status' => 'error', 'message' => "Ruta no encontrada: {$method} {$route}"], JSON_UNESCAPED_UNICODE);
} catch (\Throwable $e) {
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
}
