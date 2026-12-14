# CEPS Suite — Control de Asistencia, Rondines y Almacén de Uniformes

Plataforma web y PWA móvil desarrollada a medida para **CEPS** para la gestión integral de asistencia en campo, verificación secuencial de rondines y control administrativo de almacén de uniformes.

- **URL de Despliegue:** `https://ceps-suite.dataholics.com.mx/`
- **Repositorio:** `DEV-Dataholics/ceps-suite`
- **Folio Galen / Cotización:** `MAPA-20261208-155504` / `COT-CEPS-2026-1203`

---

## Alcance Operativo y Módulos

### Fase 1 — Prioridad Operativa (Demo Diciembre · Go-Live 1 Enero 2027)
- **MOD-01: Control de Asistencia y Checador Móvil (PWA)**
  - Escaneo de código QR o de barras, geolocalización por GPS y fotografía selfie de verificación.
  - Selector rápido por planta (**121 plantas/puntos en 6 zonas**: ZONA 1–3, BRP, CHIHUAHUA, K-9) con padrón precargado de guardias y opción **"Otros"** para cubre-descansos (distinguiendo *Punto Base* vs. *Planta cubierta*).
  - Soporte de turnos nocturnos de 12 h (`18:30–06:30` cruzando medianoche), permisos intrajornada (`SALIDA_PERMISO` / `ENTRADA_PERMISO`), 15 siglas operativas de incidencia (`P, V, I, D, DT, F, B, C, /, S, PP, PD, PN, PM`) y calendario de Días Festivos LFT.
  - Exportación automática de bitácoras a Excel (cuadrando con las 20 columnas `B–U` de `BASE DE DATOS` y llave `Fecha + Código Desglose` con sufijo de puesto) y PDF para nómina.
- **MOD-02: Control de Rondines y Patrullaje**
  - Escaneo secuencial de checkpoints (`30` hasta `200` puntos por planta vía QR / NFC).
  - Registro de tiempos de recorrido por apostamiento y semaforización visual (verde = circuito completo, rojo = puntos omitidos) con reportes ejecutivos.

### Fase 2 — Administración y Almacén (Enero 2027)
- **MOD-03: Control de Almacén e Inventario de Uniformes (PC / Web)**
  - Catálogo completo de prendas y tallas con cálculo automático de stock disponible.
  - Entradas de proveedor, historial de salidas, kardex individual por guardia y flujo de autorización con firma digital gerencial.

---

## Documentación del Proyecto
- [Propuesta Comercial](docs/COMMERCIAL_PROPOSAL.md)
- [Statement of Work (SOW)](docs/COMMERCIAL_SOW.md)
- [Catálogo de Módulos MVP](docs/MVP_MODULES.json)
- [Esquema Inicial SQL](docs/INITIAL_SCHEMA.sql)

---

## Gobernanza TiRA & Resolve ServiceDesk
- **Empresa en Resolve:** `CEPS` (`company_id: 9`)
- **Convención de Tickets:** `[CEPS-SUITE] MOD-XX: <Título del requerimiento>`
- **Tickets Génesis:** `#926` (`DDL-00`), `#927` (`MOD-01`), `#928` (`MOD-02`), `#929` (`MOD-03`).
- **Seguridad:** Las credenciales locales y de despliegue viven estrictamente fuera del control de versiones (`credentials/` y `.env` excluidos en `.gitignore`).
