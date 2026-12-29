# MARTCOM AI — Mía

Asistente virtual que junta los datos del cliente en Chatwoot y asigna el chat a un asesor.

- Datos: necesidad, nombre, edad, ocupación, CURP y NSS (se pide una vez, no es obligatorio).
- Asigna de inmediato si piden un asesor, reportan un pago o están molestos.
- `/panel`: asesores, días de trabajo, estadísticas de servicio, desempeño por asesor y auditoría de los chats que asigna Mía. Cada persona entra con su usuario (administrador, supervisor o auditor). `INSPECTOR_ADMIN_TOKEN` es la clave maestra para crear el primer administrador o recuperar el acceso.
- `/inspector`: revisión técnica de conversaciones. Requiere `INSPECTOR_TOKEN`.

Datos persistentes en `/app/data`. Pruebas: `npm test`.
