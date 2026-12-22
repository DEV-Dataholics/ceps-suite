<?php

namespace CepsSuite\Controllers;

use CepsSuite\Database;
use PDO;

class AuthController
{
    public const PERFILES_VALIDOS = [
        'Caseta / Guardia',
        'Jefe de Grupo / Supervisor',
        'Recursos Humanos',
        'Nóminas y Cumplimiento STPS',
        'Solo Lectura',
        'Administrador',
    ];

    public static function ensureSchema(): void
    {
        $pdo = Database::conn();
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS ceps_usuarios (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                usuario VARCHAR(80) NOT NULL,
                nombre_completo VARCHAR(160) NOT NULL,
                perfil ENUM('Caseta / Guardia','Jefe de Grupo / Supervisor','Recursos Humanos','Nóminas y Cumplimiento STPS','Solo Lectura','Administrador') NOT NULL,
                password_hash VARCHAR(255) NOT NULL,
                activo TINYINT(1) NOT NULL DEFAULT 1,
                ultimo_acceso DATETIME NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_ceps_usuario (usuario)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ");
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS ceps_sesiones (
                token VARCHAR(96) NOT NULL,
                usuario_id BIGINT UNSIGNED NOT NULL,
                expires_at DATETIME NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (token),
                KEY idx_ses_usuario (usuario_id),
                CONSTRAINT fk_ses_usuario FOREIGN KEY (usuario_id) REFERENCES ceps_usuarios(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ");

        try {
            $col = $pdo->query("SHOW COLUMNS FROM ceps_usuarios LIKE 'perfil'")->fetch(PDO::FETCH_ASSOC);
            if ($col && isset($col['Type']) && !str_contains((string) $col['Type'], 'Solo Lectura')) {
                $pdo->exec("ALTER TABLE ceps_usuarios MODIFY COLUMN perfil ENUM('Caseta / Guardia','Jefe de Grupo / Supervisor','Recursos Humanos','Nóminas y Cumplimiento STPS','Solo Lectura','Administrador') NOT NULL");
            }
        } catch (\Throwable $e) {
            // ignore if already altered
        }

        $count = (int) $pdo->query("SELECT COUNT(*) FROM ceps_usuarios")->fetchColumn();
        if ($count === 0) {
            $stmt = $pdo->prepare("INSERT INTO ceps_usuarios (usuario, nombre_completo, perfil, password_hash, activo) VALUES (?, ?, ?, ?, 1)");
            $stmt->execute(['admin', 'Administrador General CEPS', 'Administrador', password_hash('CepsAdmin2026!', PASSWORD_BCRYPT)]);
            $stmt->execute(['caseta', 'Caseta Operativa CEPS', 'Caseta / Guardia', password_hash('CepsCaseta2026!', PASSWORD_BCRYPT)]);
        }
    }

    public static function extractToken(): ?string
    {
        $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if (preg_match('/Bearer\s+(\S+)/i', $auth, $m)) {
            return trim($m[1]);
        }
        $q = trim((string) ($_GET['token'] ?? ''));
        return $q !== '' ? $q : null;
    }

    public static function requireAuth(): array
    {
        self::ensureSchema();
        $token = self::extractToken();
        if ($token === null) {
            http_response_code(401);
            echo json_encode(['status' => 'error', 'message' => 'No autenticado.'], JSON_UNESCAPED_UNICODE);
            exit;
        }
        $pdo = Database::conn();
        $stmt = $pdo->prepare("
            SELECT u.id, u.usuario, u.nombre_completo, u.perfil, u.activo
            FROM ceps_sesiones s
            INNER JOIN ceps_usuarios u ON u.id = s.usuario_id
            WHERE s.token = ? AND s.expires_at > NOW() AND u.activo = 1
            LIMIT 1
        ");
        $stmt->execute([$token]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$user) {
            http_response_code(401);
            echo json_encode(['status' => 'error', 'message' => 'Sesión inválida o expirada.'], JSON_UNESCAPED_UNICODE);
            exit;
        }
        $user['id'] = (int) $user['id'];
        $user['activo'] = (int) $user['activo'];
        return $user;
    }

    public static function requireAdmin(array $user): void
    {
        if (($user['perfil'] ?? '') !== 'Administrador') {
            http_response_code(403);
            echo json_encode(['status' => 'error', 'message' => 'Acceso restringido al perfil Administrador.'], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    public static function login(): array
    {
        self::ensureSchema();
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $usuario = trim((string) ($raw['usuario'] ?? ''));
        $password = (string) ($raw['password'] ?? '');

        if ($usuario === '' || $password === '') {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Ingrese usuario y contraseña.'];
        }

        $pdo = Database::conn();
        $stmt = $pdo->prepare("SELECT id, usuario, nombre_completo, perfil, password_hash, activo FROM ceps_usuarios WHERE usuario = ? LIMIT 1");
        $stmt->execute([$usuario]);
        $u = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$u || !password_verify($password, (string) $u['password_hash'])) {
            http_response_code(401);
            return ['status' => 'error', 'message' => 'Usuario o contraseña incorrectos.'];
        }
        if ((int) $u['activo'] !== 1) {
            http_response_code(403);
            return ['status' => 'error', 'message' => 'Esta cuenta está desactivada. Contacte al Administrador.'];
        }

        $token = bin2hex(random_bytes(32));
        $pdo->prepare("INSERT INTO ceps_sesiones (token, usuario_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 7 DAY))")
            ->execute([$token, (int) $u['id']]);
        $pdo->prepare("UPDATE ceps_usuarios SET ultimo_acceso = NOW() WHERE id = ?")
            ->execute([(int) $u['id']]);

        return [
            'status' => 'ok',
            'token'  => $token,
            'user'   => [
                'id'              => (int) $u['id'],
                'usuario'         => $u['usuario'],
                'nombre_completo' => $u['nombre_completo'],
                'perfil'          => $u['perfil'],
            ],
            'server_time' => date('Y-m-d H:i:s'),
            'timezone'    => 'America/Ciudad_Juarez',
        ];
    }

    public static function logout(): array
    {
        $token = self::extractToken();
        if ($token !== null) {
            $pdo = Database::conn();
            $pdo->prepare("DELETE FROM ceps_sesiones WHERE token = ?")->execute([$token]);
        }
        return ['status' => 'ok'];
    }

    public static function indexUsuarios(array $actor): array
    {
        self::requireAdmin($actor);
        $pdo = Database::conn();
        $rows = $pdo->query("SELECT id, usuario, nombre_completo, perfil, activo, ultimo_acceso, created_at FROM ceps_usuarios ORDER BY id ASC")->fetchAll(PDO::FETCH_ASSOC);
        return ['status' => 'ok', 'usuarios' => $rows];
    }

    public static function createUsuario(array $actor): array
    {
        self::requireAdmin($actor);
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $usuario = trim((string) ($raw['usuario'] ?? ''));
        $nombre = trim((string) ($raw['nombre_completo'] ?? ''));
        $perfil = trim((string) ($raw['perfil'] ?? ''));
        $password = (string) ($raw['password'] ?? '');
        $activo = isset($raw['activo']) ? (int) (bool) $raw['activo'] : 1;

        if ($usuario === '' || $nombre === '' || strlen($password) < 6) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Usuario, nombre completo y contraseña (mín. 6 caracteres) son obligatorios.'];
        }
        if (!in_array($perfil, self::PERFILES_VALIDOS, true)) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Perfil operativo inválido.'];
        }

        $pdo = Database::conn();
        $exists = $pdo->prepare("SELECT id FROM ceps_usuarios WHERE usuario = ?");
        $exists->execute([$usuario]);
        if ($exists->fetchColumn()) {
            http_response_code(409);
            return ['status' => 'error', 'message' => "El usuario '{$usuario}' ya existe."];
        }

        $stmt = $pdo->prepare("INSERT INTO ceps_usuarios (usuario, nombre_completo, perfil, password_hash, activo) VALUES (?, ?, ?, ?, ?)");
        $stmt->execute([$usuario, $nombre, $perfil, password_hash($password, PASSWORD_BCRYPT), $activo]);
        $id = (int) $pdo->lastInsertId();

        return ['status' => 'ok', 'id' => $id];
    }

    public static function updateUsuario(array $actor, int $id): array
    {
        self::requireAdmin($actor);
        $raw = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $pdo = Database::conn();
        $cur = $pdo->prepare("SELECT id, usuario, nombre_completo, perfil, activo FROM ceps_usuarios WHERE id = ?");
        $cur->execute([$id]);
        $row = $cur->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            http_response_code(404);
            return ['status' => 'error', 'message' => 'Usuario no encontrado.'];
        }

        $nombre = isset($raw['nombre_completo']) && trim((string) $raw['nombre_completo']) !== '' ? trim((string) $raw['nombre_completo']) : $row['nombre_completo'];
        $perfil = isset($raw['perfil']) && trim((string) $raw['perfil']) !== '' ? trim((string) $raw['perfil']) : $row['perfil'];
        if (!in_array($perfil, self::PERFILES_VALIDOS, true)) {
            http_response_code(422);
            return ['status' => 'error', 'message' => 'Perfil operativo inválido.'];
        }
        $activo = array_key_exists('activo', $raw) ? (int) (bool) $raw['activo'] : (int) $row['activo'];

        if (isset($raw['password']) && trim((string) $raw['password']) !== '') {
            $pass = (string) $raw['password'];
            if (strlen($pass) < 6) {
                http_response_code(422);
                return ['status' => 'error', 'message' => 'La nueva contraseña debe tener al menos 6 caracteres.'];
            }
            $pdo->prepare("UPDATE ceps_usuarios SET nombre_completo = ?, perfil = ?, activo = ?, password_hash = ? WHERE id = ?")
                ->execute([$nombre, $perfil, $activo, password_hash($pass, PASSWORD_BCRYPT), $id]);
        } else {
            $pdo->prepare("UPDATE ceps_usuarios SET nombre_completo = ?, perfil = ?, activo = ? WHERE id = ?")
                ->execute([$nombre, $perfil, $activo, $id]);
        }

        if ($activo === 0) {
            $pdo->prepare("DELETE FROM ceps_sesiones WHERE usuario_id = ?")->execute([$id]);
        }

        return ['status' => 'ok'];
    }
}
