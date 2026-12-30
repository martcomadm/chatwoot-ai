## Core V3.14.0 — Teléfono para llamar y participantes
- Si el cliente pide que le llamen, la nota para el asesor empieza con su número (el de WhatsApp y, si dio otro en el chat, ese también). También sale cuando pide un asesor.
- En toda asignación o reasignación se quitan los participantes del chat, también si se asigna a mano o con reglas de Chatwoot (necesita el evento "conversation_updated" en el webhook).

## Core V3.13.0 — Porcentaje de chats por asesor
- Un asesor puede recibir un porcentaje fijo de los chats nuevos; el resto se reparte por turno entre los demás. Quien tiene porcentaje no entra al turno ni recibe chats que se le quitan a otros.
- Opciones: asignar en cuanto llega, sin que Mía escriba (a cualquier hora), y recibir aunque no esté Disponible sin que se le quiten los chats.

## Core V3.12.0 — Registro de conexiones
- Asesores > Conexiones: a qué hora se conectó y desconectó cada quien, tiempo Disponible y Ocupado, línea del día y cada cambio.
- Se revisa Chatwoot cada minuto y se guarda 120 días en `/app/data/presence-log.json`. Los ratos en que el servicio estuvo apagado quedan sin registro.

## Core V3.11.0 — Disponibilidad de Chatwoot
- Solo asigna a asesores que estén Disponibles en Chatwoot (ni Ocupado ni Desconectado). Se puede apagar en Estadísticas.
- Si nadie está Disponible, el chat espera y se asigna en cuanto alguien lo esté. Si Chatwoot no informa la disponibilidad, asigna como antes.
- El panel muestra el estado de cada asesor.

## Core V3.10.0 — Cambio de asesor y chats sin respuesta
- Si el asesor no contesta un chat nuevo dentro de la meta (Estadísticas), Mía lo pasa al siguiente, quita a los participantes anteriores y deja una nota. Solo cuenta el horario de atención y cada asesor lo recibe una vez.
- No se mueve si alguien ya contestó, lo cerró o lo reasignó a mano. Los chats asignados antes de esta versión no se tocan.
- Si el cliente deja de contestarle a Mía por 20 minutos, el chat pasa al asesor en turno.
- Los mensajes que llegan fuera de horario pasan a un asesor al abrir.
- Estadísticas y Desempeño muestran los chats que se le quitaron a cada asesor.

## Core V3.9.0 — Panel más fácil de usar
- Página de Inicio con lo que hay que atender, menú lateral con iconos y barra inferior en celular.
- Periodos con botones, asesores con iniciales, textos más sencillos y botón "Siguiente por revisar" en Auditoría.
- Letra Nunito incluida en el proyecto (licencia OFL).

## Core V3.8.1 — Recomendaciones del equipo en Estadísticas
- Tiempos, horas fuertes, seguimiento, datos completos y demanda, con el dato que respalda cada recomendación.

## Core V3.8.0 — Usuarios del panel
- Acceso con usuario y contraseña: administrador, supervisor y auditor. Los permisos se revisan en el servidor.
- Contraseña temporal al crear el acceso, sesión de 12 horas y límite de intentos.
- Las revisiones de auditoría guardan quién las hizo.
- `INSPECTOR_ADMIN_TOKEN` queda como clave maestra.

## Core V3.7.0 — Desempeño de asesores
- `/panel#desempeno`: productividad, comparación con el equipo, fortalezas, áreas de oportunidad y recomendaciones con enlaces a los chats.
- Con menos de 5 chats no se evalúa al asesor; solo se avisa lo urgente. Las ventas salen de la etiqueta `venta`.

## Core V3.6.1 — Modo oscuro en el panel
- Sigue el modo del equipo y se puede cambiar con un botón; se recuerda en cada navegador.

## Core V3.6.0 — Estadísticas de servicio
- `/panel#estadisticas`: primera respuesta del asesor, cumplimiento de meta, respuesta de Mía, tiempo hasta asignar, clientes esperando, horarios y resultados por asesor.
- Tiempo real completo o solo horario de atención; horario y meta se editan ahí mismo.
- Guarda solo hora y autor de cada mensaje en `/app/data/service-stats.json`.

## Core V3.5.2 — Auditoría solo de los chats de Mía
- Muestra los chats que asignó Mía desde la V3.4 y, aparte, los que todavía trae ella. Los anteriores y los de otras cuentas no aparecen ni se pueden abrir.
- Filtro por fecha de asignación.

## Core V3.5.1 — Auditoría por fechas
- Filtro Desde/Hasta y elección entre fecha del último mensaje o de entrada.

## Core V3.5.0 — Auditoría de chats
- `/panel#auditoria`: todos los chats de la bandeja, leídos de Chatwoot, con conversación completa, datos y avisos.
- Avisos: cliente sin respuesta por más de 15 minutos, asesor que no ha escrito, chat sin asesor y errores de Mía.
- Revisión por chat (bien o con error) con nota. Se guarda en `/app/data/audit-reviews.json`.
- Sustituye a la pestaña Chats.

## Core V3.4.1 — Quitar usuarios del panel
- Botón Quitar en cada usuario y lista de Quitados para regresarlos. No modifica Chatwoot.

## Core V3.4.0 — Mía junta datos y asigna
- Se presenta siempre como Mía, asistente virtual. Ya no usa el nombre de un asesor ni vende o cotiza.
- Pide necesidad, nombre, edad, ocupación y CURP. El NSS se pide una sola vez; si no lo tiene o no contesta en 10 minutos, asigna igual.
- Transcribe audios. Lee fotos y PDF: INE, CURP, NSS y comprobantes de pago. Un archivo por sí solo ya no asigna.
- Pedir asesor, reportar un pago o molestarse asigna de inmediato.
- Panel nuevo en `/panel` (clave: `INSPECTOR_ADMIN_TOKEN`): asesores por día y estado de los chats. Sustituye al Control operativo.
- El turno es de quien lleva más tiempo sin recibir un chat. Si Chatwoot rechaza a un asesor, pasa al siguiente.
- Sin asesores disponibles, el chat queda pendiente y se reintenta cada 5 minutos.
- Los asesores se guardan en `/app/data/advisors.json`; la primera vez se copian de `handoff-config.json`, que no se modifica.
- Los modelos retirados por OpenAI se cambian por su reemplazo.

## Inspector V1.6.1 — Correcciones del Inspector
- Elimina bloque duplicado dentro de `setRange()` que volvía a registrar listeners en cada clic de fecha (acciones de asesores repetidas N veces).
- Control Operativo: "Siguiente" y "Último" vuelven a mostrarse (se leía la rotación como objeto en lugar de array).
- Saltos de línea correctos en los diálogos de confirmación.
- El token administrador se valida al abrir el panel (`GET /inspector/api/control/admin-check`).
- `esc()` escapa comillas; se escapan fecha de excepciones y fechas del historial.
- Aviso antes de descartar cambios sin guardar en rotaciones; reabrir el panel ya no los pierde.
- Los menús ⋮ se cierran al hacer clic fuera.
- Se elimina código muerto de la UI anterior.
- Tokens solo por header (se retira `?token=`) y comparación en tiempo constante.
- Versiones unificadas en `src/version.js` (Core desde package.json): header, `/inspector/api/health`, `/`, `/health` y logs.

## Core V3.3.3 — Conversational Patience & Data Collection Control
- Estados persistentes para CURP/NSS: promised_later, searching, unavailable, declined, received.
- Sensitive Data Pressure Guard.
- Respeta "mañana te lo mando", "espérame", "lo estoy buscando", "no me sé su CURP".
- Preguntas directas tienen prioridad y no terminan inmediatamente en CURP/NSS.
- CURP deja de funcionar como fallback universal.
- Protección adicional de nombre para frases que comienzan con "Sería".
- Se conserva Inspector V1.6 Analytics & Forecasting.
- Corrige referencia residual `joined` en Negation Scope.

## Core V3.3.2.1 — Negation Scope Hotfix
- Corrige ReferenceError: joined is not defined.
- El Negation Scope Resolver usa el texto entrante real disponible.
- Inspector V1.5.2 sin cambios.

## Core V3.3.2 — Negation Scope Resolver
- Evita falsos rechazos por falta de comas.
- Ambigüedad obliga confirmación.
- Rechazos claros siguen funcionando.

## Core V3.3.1 — Interrupt & Slot Discipline
- Nueva intención Cotización para completar semanas.
- Interrupt Layer y precio 3-strikes.
- IMSS natural confirmado bloquea repetición.
- Name Guard reforzado.
- Edad antes que nombre en cotización de semanas.

## Inspector V1.5.2 — Interaction Wiring Fix
- Reconecta todos los listeners del Control Center.
- Corrige X/cierre del modal secundario.
- Restablece drag & drop, mover, copiar, quitar y eliminar.
- Agrega alta manual por ID + nombre.

## Inspector V1.5.1 — Modal Stack & Delete Fix
- Corrige z-index de Agregar asesor.
- X, fondo y Escape cierran el modal secundario.
- Quitar asesor de un turno.
- Eliminar asesor del catálogo con protecciones.

## Inspector V1.5 — Dynamic Operations UI
- Pestañas por turno.
- Drag & drop.
- Menú contextual por asesor.
- Buscador y modal de agregar asesor.
- Excepciones e historial en vistas separadas.

## Inspector V1.4.2 — Agent Assignment Manager
- Mover asesores entre WEEKDAY/SATURDAY/SUNDAY.
- Copiar asesores sin retirarlos del grupo original.
- Lista maestra de asesores.
- Prevención de duplicados por ID.
- Auditoría de movimientos y copias.

## Inspector V1.4.1 — Control Modal Fix
- Corrige botón Control Operativo sin respuesta.
- Restaura listeners del modal, presets de fecha y ordenamiento.
- Enter en token administrador abre el control.
- Clic fuera del modal lo cierra.

## Inspector V1.4 — Operations Control Center
- Filtros por fecha y ordenamiento.
- Rotación editable desde Inspector.
- Activar/desactivar asesores.
- Excepciones por fecha.
- Token administrador separado.
- Configuración persistente en /app/data/handoff-config.json.

# CHANGELOG

## V3.3.0 — Conversational Judgment Engine
- Question Priority Engine.
- Human Preference handoff.
- Price/Trust objection routing.
- Slot Governance (`ask_later`, `unavailable`, `refused`).
- Subject Resolver V2.
- Protection against courtesy phrases as names.
- Inspector 1.3 judgment observability.
- No destructive memory migration.


## V3.2.2 — Advisor Affinity
- El asesor real se reserva al inicio de la conversación.
- MARTCOM AI se presenta con el nombre del asesor reservado.
- El handoff usa exactamente el mismo `assignee_id`.
- La rotación avanza al reservar, no al transferir.
- Reintentos de handoff conservan el asesor reservado.
- Persistencia de reservas en `handoff-rotation.json`.
- Compatibilidad con conversaciones antiguas.
- Inspector 1.2.1 agrega verificación de coincidencia presentación/handoff.
- Nuevos eventos `advisor_affinity_*`.

# Inspector V1.2 — Operations & Handoff Observatory

- Mantiene Core MARTCOM AI V3.2.1.
- Añade observabilidad de handoff y rotación real.
- Añade embudo de conversación y estados de slots.
- Añade métricas de distribución por asesor.
- Añade vista del Conversation Orchestrator.
- Inspector continúa estrictamente en solo lectura.

# CHANGELOG

## V3.2.1 — Automatic Handoff Router
- Asignación automática después del resumen privado.
- Rotación dominical: Elizabeth (25), Jonathan (20), Tonatiuh (31).
- Rotación sabatina: Alberto Gonzalez (40), Pamela (26), Vicente (32).
- Persistencia independiente en `/app/data/handoff-rotation.json`.
- El contador solo avanza tras confirmación exitosa de Chatwoot.
- Handoff fallido queda pendiente y es observable/reintentable.
- Inspector muestra asesor real, turno, posición y errores de asignación.
- Días de semana permanecen sin asignación automática hasta configurar `HANDOFF_WEEKDAY_AGENTS`.

## V3.2.0 — Conversation Orchestrator
- Direct Answer First para preguntas explícitas.
- Trust Intent y B2B/Proveedor.
- Age Extractor V2.
- CURP Normalizer V2.
- Unavailable slots.
- Subject Resolver para casos de familiares.
- Multi-Fact Extraction.
- Nuevos eventos del Inspector.


## V3.1.2 — Conversation Reliability Engine
- Message deduplicator.
- Answer/Slot Resolver.
- Resolved Questions Guard.
- Name Extractor 2.0.
- Semantic Normalizer y conflictos deterministas.
- Frustration Circuit Breaker.
- Inspector actualizado con señales de confiabilidad.
- 18 pruebas automatizadas aprobadas.

## V3.1.1.1 — Inspector Frontend Fix
- JavaScript externo para evitar fallos del script inline.
- CSS externo.
- Token persistente en sessionStorage.
- Enter y botón Actualizar cargan el Inspector.
- Event delegation para conversaciones y pestañas.
- Ruta estática `/inspector/assets`.
- Sin cambios en el motor de atención.

# CHANGELOG

## 3.1.1

### Inspector 1.1
- Dashboard con KPIs operativos.
- Búsqueda y filtros por intención, asesor, fase y temperatura.
- Expediente por pestañas.
- Vista auditable “¿Por qué?”.
- Timeline enriquecido.
- Alertas de calidad.
- Centro de diagnóstico del sistema.
- Eventos `memory_updated`, `quality_checked`, `quality_repair` y `quality_fallback`.
- Pruebas del servicio del Inspector.

### Compatibilidad
- Conserva Intent Engine V3.1.0.
- No requiere variables nuevas.
- Inspector continúa en modo solo lectura.

## 3.1.0

### Nuevo

- Intent Engine basado en reglas y puntajes.
- Catálogo inicial de intenciones MARTCOM.
- Confianza, prioridad, evidencia y alternativas de clasificación.
- Persistencia y visualización de intención en el Inspector.
- Evento observable `intent_classified`.
- Flujo especializado para retiro de AFORE por fallecimiento.
- Pruebas automatizadas del Intent Engine.

### Corregido

- Los casos de AFORE por fallecimiento ya no siguen automáticamente el formulario de afiliación.
- Una respuesta “sí” sobre la afiliación del fallecido no se guarda como IMSS actual del cliente.
- Se evita pedir actividad, CURP o cotización en el flujo especializado.

### Compatibilidad

- Conserva la memoria existente de V3.0.1.2.
- No requiere nuevas variables de entorno.
- Conserva el Inspector y la corrección de firma del asesor.

## 3.0.1.2

- Compatibilidad de `memories.list()` para el Inspector.
- Corrección de errores al listar conversaciones.

## 3.0.1.1

- Eliminación automática de firmas accidentales del asesor.