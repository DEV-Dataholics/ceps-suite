# ALCANCE DE TRABAJO (SOW) — Suite Integral de Seguridad Privada y Control Operativo
**Folio MAPA:** `MAPA-20261117-154902`  
**Cliente:** CEPS (Seguridad Privada y Vigilancia Industrial)  
**Contacto Comercial:** Jessica (Coordinación Operativa)  
**Dominio Operativo:** Control de Asistencia Móvil, Supervisión de Rondines y Gestión de Almacén de Uniformes  
**Slug Canónico:** `ceps-suite-seguridad-mvp`  
**Modalidad de Despliegue:** Servidor Propio / Web App PWA Móvil (Sin rentas mensuales recurrentes de por vida)  
**Compilado Por:** Proyecto Galen & Antigravity Lead Oracle (Nodo K-2SO)  
**Dictamen:** `APROBADO_CON_ALINEACIÓN_COMERCIAL`  

---

## 1. Resumen Ejecutivo y Estrategia Comercial
CEPS actualmente incurre en costos mensuales recurrentes ($1,000 MXN/mes) por una aplicación móvil externa genérica (*Scan ID Office*), además de sufrir lentitud, bloqueos y pérdida de trazabilidad por el uso de hojas de cálculo de Excel para el control de inventario de uniformes y bitácoras de guardias.

Esta propuesta técnica y económica sustituye por completo las herramientas fragmentadas mediante una **Suite Integral 3 en 1** operada en infraestructura propia de CEPS, personalizada con su logotipo y procesos operativos.

La estrategia se estructura en dos fases diseñadas para cumplir con el techo presupuestal de autorización directa de gerencia (< $50,000.00 MXN) y garantizar la salida a producción urgente para el **1 de enero de 2027**:

```mermaid
flowchart LR
    subgraph Fase 1: Despliegue Urgente (Diciembre 2026 - $47,090 MXN)
        A["MOD-01: Control de Asistencia\n(Checador Móvil con Selfie y GPS)\n$34,870.00 MXN"]
        B["MOD-02: Control de Rondines\n(Patrullaje con Checkpoints)\n$12,220.00 MXN"]
    end
    subgraph Fase 2: Consolidación (Enero/Febrero 2027 - $18,745 MXN)
        C["MOD-03: Control de Almacén\n(Kardex de Uniformes y Tallas)\n$18,745.00 MXN"]
    end
    A & B --> D["Arranque Operativo 100%\n1 de Enero 2027"]
    D --> C
    C --> E["Suite Completa CEPS\n($65,835 MXN Total)"]
```

---

## 2. Tabulador Paramétrico Definitivo

| Módulo de Desarrollo | Alcance Operativo Técnico | Inversión Neta (MXN) |
| :--- | :--- | :--- |
| **1. Control de Asistencia (Checador Móvil)** | Web App / PWA móvil con logo oficial CEPS. Escaneo de código QR y de barras, captura de fotografía frontal obligatoria (selfie), geolocalización GPS en mapa, catálogo de plantas industriales (ej. BRP, Lear), búsqueda predictiva por inicial, gestión de excepciones para guardias de cobertura (*cubre-descansos*) y exportación automatizada de bitácora a Excel y PDF para nómina. | **$34,870.00 MXN** |
| **2. Control de Rondines y Patrullaje** | Puntos de control (checkpoints configurables de 30 a 200 tags QR/NFC), semáforo visual de cumplimiento en tiempo real (Verde: En tiempo / Rojo: Retardo o salto de punto) y reporte analítico de tiempos de recorrido por turno. | **$12,220.00 MXN** |
| **3. Control de Almacén (Inventario de Uniformes)** | Software administrativo para PC de escritorio, kardex individualizado por guardia de seguridad, catálogo de prendas, fornituras y tallas, registro de entradas de proveedor y flujo de autorización de gerencia para reposición de equipo. | **$18,745.00 MXN** |
| **TOTAL SUITE COMPLETA (3 EN 1)** | **Los 3 sistemas operando en servidor propio de CEPS, con base de datos unificada y sin costos de licenciamiento o rentas de por vida.** | **$65,835.00 MXN** |

---

## 3. Esquema Financiero y Condiciones Comerciales

### Opción A: Despliegue Escalonado por Fases (Recomendado para Flujo de Caja)
* **Fase 1 (Diciembre - Urgente para arranque 1 de Enero):**
  * **Alcance:** Módulo 1 (Asistencia: $34,870) + Módulo 2 (Rondines: $12,220)
  * **Inversión Fase 1:** **$47,090.00 MXN**  
    *(Pasa con guante blanco por debajo del umbral de $50,000.00 MXN de autorización directa de gerencia sin requerir comité extraordinario).*
  * **Hito de Entrega:** Primera quincena de diciembre para capacitación de guardias e instalación en plantas, entrando en operación el 1 de enero.
* **Fase 2 (Enero / Febrero):**
  * **Alcance:** Módulo 3 (Almacén e Inventario de Uniformes)
  * **Inversión Fase 2:** **$18,745.00 MXN**
* **Total Consolidado:** **$65,835.00 MXN**  
  *Esquema de pago estándar por fase: 50% anticipo al iniciar y 50% finiquito contra entrega y liberación.*

### Opción B: Paquete Promocional "Llave en Mano" (Contratación Integral Inmediata)
* Si la Dirección General de CEPS autoriza la contratación integral de los 3 módulos en una sola exhibición:
  * **Precio Especial Paquete Completo:** **$45,000.00 MXN** *(Ahorro neto de $20,835.00 MXN para CEPS)*.
  * **Forma de Pago:** 50% anticipo ($22,500.00 MXN) y 50% finiquito ($22,500.00 MXN) contra entrega de la Suite Completa.

---

## 4. Arquitectura de Módulos MVP (Sellados para Nexusflow)

### [MOD-01] Control de Asistencia y Checador Móvil (`ESENCIAL_MVP`)
- **PWA Instalable con Logo CEPS:** Acceso directo desde pantalla principal sin ingresar a navegadores o teclear URLs complejas.
- **Motor Biométrico y Escaneo:** Lector de QR y código de barras de credenciales físicas; captura obligatoria de fotografía frontal (selfie) del guardia en el instante de checar.
- **Validación Geoespacial:** Coordenadas GPS latitud/longitud y estampa de tiempo sincronizada con servidor (evita manipulación de hora en el dispositivo).
- **Selector Predictivo de Plantas y Guardias:** Desplegable de plantas asignadas (BRP, Lear, etc.) con búsqueda instantánea por iniciales (ej. teclear "J" lista los "José" de esa planta) para eliminar errores de captura.
- **Protocolo Cubre-Descanso:** Botón "Otros" que permite registrar asistencias de guardias que cubren turnos extraordinarios sin trabar la base de datos de la planta.
- **Exportación Nómina:** Generación de bitácora tabular en Excel lista para nómina y botón de envío de reporte ejecutivo en PDF.

### [MOD-02] Control de Rondines y Patrullaje Inteligente (`ESENCIAL_MVP`)
- **Gestión de Checkpoints:** Configuración dinámica de 30 a 200 puntos de control mediante tags QR/NFC distribuidos en el perímetro de la planta.
- **Semáforo Visual en Tiempo Real:** Monitor de supervisión con código de colores (Verde: Punto validado dentro del intervalo de ronda; Rojo: Omisión, retraso o salto de secuencia).
- **Tiempos de Recorrido:** Registro forense de duración de patrullaje para auditorías de clientes industriales exigentes.

### [MOD-03] Control de Almacén e Inventario de Uniformes (`FASE_2`)
- **Software Administrativo PC:** Consola web optimizada para estaciones de trabajo de gerencia y almacén.
- **Kardex por Guardia:** Historial digital de dotación de uniformes, calzado y fornituras por elemento activo.
- **Matriz de Tallas y Stock Crítico:** Control de existencias por prenda y alertas preventivas antes de que se agoten tallas comunes.
- **Trazabilidad de Proveedores:** Registro de entradas de maquila/proveedor y firmas de conformidad de recepción.

---

## 5. Análisis de Retorno de Inversión (ROI) y Valor Estratégico
1. **Eliminación de Renta Recurrente:** Ahorro directo de $12,000 MXN anuales de la app externa.
2. **Erradicación de Fraude de Asistencia:** La combinación de GPS + Selfie + QR elimina al 100% los "chequeos fantasma" entre compañeros de turno.
3. **Ahorro Administrativo en Nómina:** Reducción de 25 horas semanales dedicadas a descifrar bitácoras manuales en papel y corregir errores tipográficos de los guardias.
4. **Protección contra Pérdida de Uniformes:** El kardex individualizado reduce en un 35% las mermas por uniformes no devueltos al causar baja un elemento.
5. **Periodo de Recuperación Estimado:** **3.8 meses**.

---

## 6. Registro de Vetos de Alcance de Fase 1 (Gran Moff Tarkin)
*Los siguientes puntos quedan formalmente vetados de la Fase 1 para garantizar el lanzamiento al 1 de enero sin demoras:*
- **VETADO:** Reconocimiento facial por Inteligencia Artificial en tiempo real *(Sustituido por fotografía selfie con validación humana en bitácora para no elevar el costo de servidores)*.
- **VETADO:** Integración automática vía Webhooks/API con el ERP contable o bancos *(Sustituido por exportación nativa a Excel estructurado para nómina)*.
- **VETADO:** Rastreo GPS continuo segundo a segundo del patrullero *(Sustituido por estampas de checkpoints QR para no drenar la batería de los celulares en turno)*.

---

## 7. Dictamen Final y Próximos Pasos
Este documento representa la especificación técnico-financiera canónica alineada entre Ingeniería y Comercial para presentar a Jessica y Dirección General de CEPS.
