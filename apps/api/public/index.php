<?php

declare(strict_types=1);

date_default_timezone_set('America/Ciudad_Juarez');

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once dirname(__DIR__) . '/src/Database.php';
require_once dirname(__DIR__) . '/src/Controllers/AuthController.php';
require_once dirname(__DIR__) . '/src/Controllers/EmpleadosController.php';
require_once dirname(__DIR__) . '/src/Controllers/ConsignaController.php';
require_once dirname(__DIR__) . '/src/XlsxBuilder.php';
require_once dirname(__DIR__) . '/src/Controllers/BootstrapController.php';
require_once dirname(__DIR__) . '/src/Controllers/ChecadasController.php';
require_once dirname(__DIR__) . '/src/Controllers/SabanaController.php';
require_once dirname(__DIR__) . '/src/Controllers/ReportesStpsController.php';
require_once dirname(__DIR__) . '/src/Controllers/RondinesController.php';
require_once dirname(__DIR__) . '/src/Controllers/UniformesController.php';
require_once dirname(__DIR__) . '/src/Controllers/DemoController.php';

$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if (str_starts_with($uri, '/api/v1')) {
    $route = substr($uri, 7) ?: '/';
} elseif (str_starts_with($uri, '/api')) {
    $route = substr($uri, 4) ?: '/';
} else {
    $route = $uri;
}

try {
    // Rutas públicas mínimas
    if ($method === 'GET' && ($route === '/health' || $route === '/')) {
        echo json_encode([
            'status'      => 'ok',
            'server_time' => date('Y-m-d H:i:s'),
            'timezone'    => 'America/Ciudad_Juarez',
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/auth/login') {
        echo json_encode(\CepsSuite\Controllers\AuthController::login(), JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Todas las demás rutas requieren sesión válida y usuario activo
    $actor = \CepsSuite\Controllers\AuthController::requireAuth();

    if (($actor['perfil'] ?? '') === 'Solo Lectura' && $method !== 'GET' && $route !== '/auth/logout') {
        http_response_code(403);
        echo json_encode([
            'status' => 'error',
            'ok' => false,
            'message' => 'Acceso denegado: el perfil Solo Lectura no tiene permisos de edición.',
            'error' => 'Acceso denegado: el perfil Solo Lectura no tiene permisos de edición.',
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if ($method === 'GET' && $route === '/auth/me') {
        echo json_encode([
            'status'      => 'ok',
            'user'        => $actor,
            'server_time' => date('Y-m-d H:i:s'),
            'timezone'    => 'America/Ciudad_Juarez',
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/auth/logout') {
        echo json_encode(\CepsSuite\Controllers\AuthController::logout(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/usuarios') {
        echo json_encode(\CepsSuite\Controllers\AuthController::indexUsuarios($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/usuarios') {
        echo json_encode(\CepsSuite\Controllers\AuthController::createUsuario($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'PATCH' && preg_match('#^/usuarios/(\d+)$#', $route, $m)) {
        echo json_encode(\CepsSuite\Controllers\AuthController::updateUsuario($actor, (int) $m[1]), JSON_UNESCAPED_UNICODE);
        exit;
    }

    if ($method === 'GET' && $route === '/empleados') {
        echo json_encode(\CepsSuite\Controllers\EmpleadosController::index($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/empleados') {
        echo json_encode(\CepsSuite\Controllers\EmpleadosController::create($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/empleados/importar') {
        echo json_encode(\CepsSuite\Controllers\EmpleadosController::importar($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'PATCH' && preg_match('#^/empleados/(\d+)$#', $route, $m)) {
        echo json_encode(\CepsSuite\Controllers\EmpleadosController::update($actor, (int) $m[1]), JSON_UNESCAPED_UNICODE);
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
    if ($method === 'POST' && $route === '/sabana/ajuste-puesto') {
        echo json_encode(\CepsSuite\Controllers\SabanaController::guardarAjustePuesto($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/checadas') {
        echo json_encode(\CepsSuite\Controllers\ChecadasController::index(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/checadas') {
        echo json_encode(\CepsSuite\Controllers\ChecadasController::create($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'PATCH' && preg_match('#^/plantas/(\d+)/selfie-config$#', $route, $m)) {
        echo json_encode(\CepsSuite\Controllers\ChecadasController::togglePlantaSelfie($actor, (int) $m[1]), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/equipos-consigna/dispositivo') {
        echo json_encode(\CepsSuite\Controllers\ConsignaController::verificarDispositivo($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/equipos-consigna') {
        echo json_encode(\CepsSuite\Controllers\ConsignaController::indexEquipos($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/equipos-consigna') {
        echo json_encode(\CepsSuite\Controllers\ConsignaController::createEquipo($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'PATCH' && preg_match('#^/equipos-consigna/(\d+)$#', $route, $m)) {
        echo json_encode(\CepsSuite\Controllers\ConsignaController::updateEquipo($actor, (int) $m[1]), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/manifiestos-lft') {
        echo json_encode(\CepsSuite\Controllers\ConsignaController::indexManifiestos($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/manifiestos-lft') {
        echo json_encode(\CepsSuite\Controllers\ConsignaController::firmarManifiesto(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/checadas/export-excel') {
        \CepsSuite\Controllers\ChecadasController::exportExcel();
    }
    if ($method === 'GET' && preg_match('#^/checadas/(?:evidencia|selfie)/([^/]+)$#', $route, $m)) {
        \CepsSuite\Controllers\ChecadasController::servirEvidencia($m[1]);
    }
    if ($method === 'GET' && $route === '/rondines/circuitos') {
        echo json_encode(\CepsSuite\Controllers\RondinesController::circuitos(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/rondines/circuitos') {
        echo json_encode(\CepsSuite\Controllers\RondinesController::crearCircuito($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'PATCH' && preg_match('#^/rondines/circuitos/(\d+)$#', $route, $m)) {
        echo json_encode(\CepsSuite\Controllers\RondinesController::actualizarCircuito($actor, (int) $m[1]), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/rondines/export-excel') {
        \CepsSuite\Controllers\RondinesController::exportExcel($actor);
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
        \CepsSuite\Controllers\ReportesStpsController::reporte1($actor);
    }
    if ($method === 'GET' && $route === '/reportes-stps/reporte2') {
        \CepsSuite\Controllers\ReportesStpsController::reporte2($actor);
    }
    if ($method === 'GET' && $route === '/reportes-stps/export-excel') {
        \CepsSuite\Controllers\ReportesStpsController::exportExcel($actor);
    }
    if ($method === 'POST' && $route === '/admin/demo-cargar') {
        echo json_encode(\CepsSuite\Controllers\DemoController::cargar($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/admin/demo-limpiar') {
        echo json_encode(\CepsSuite\Controllers\DemoController::limpiar($actor), JSON_UNESCAPED_UNICODE);
        exit;
    }

    http_response_code(404);
    echo json_encode(['status' => 'error', 'message' => "Ruta no encontrada: {$method} {$route}"], JSON_UNESCAPED_UNICODE);
} catch (\Throwable $e) {
    error_log('[CEPS-SUITE API ERROR] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => 'Ocurrió un error interno al procesar la solicitud. Por favor intente nuevamente.'], JSON_UNESCAPED_UNICODE);
}
