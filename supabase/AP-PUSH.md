# AP ACCESORIOS: piloto Web Push

**No desplegado.** La rama de GitHub no publica cambios en la app en vivo. El SQL de instalación deja los eventos comerciales apagados.

## Qué avisa

- Administradores con avisos activados: correo confirmado de una cuenta nueva, pedido nuevo pendiente de aprobación, pedido en preparación pendiente de despacho, entrega confirmada, solicitud de crédito nueva y comprobante de cuota pendiente.
- Cliente titular: pedido confirmado/en preparación/despachado/cancelado y novedades en su solicitud de crédito o comprobante.
- El aviso en pantalla bloqueada no lleva montos, comprobantes, documentos, IDs visibles ni nombres. Al pulsarlo abre la app: el inicio de sesión y las reglas existentes deciden qué pantalla y qué datos puede ver cada persona.
- Un pedido nuevo pendiente de aprobación produce un único aviso. No hay aviso repetitivo por seguir pendiente. El dispositivo se desactiva al cerrar sesión; esa instalación se debe reactivar si se vuelve a iniciar sesión.
- En iOS 16.4 o posterior, abrir desde la pantalla de inicio y pulsar Activar. En Android se requiere un navegador que admita Push API, y conceder el permiso.

## Prueba controlada y despliegue (no ejecutados en producción)

1. Usar un proyecto de pruebas o una rama de base de datos sin copiar clientes. Verificar el esquema primero y crear dos cuentas de prueba, un admin y un cliente, por el flujo normal. Usar una URL HTTPS de staging con un origen diferente; configurar su URL de Supabase y la clave pública del proyecto de pruebas, nunca una clave de servicio en el navegador.
2. Aplicar y verificar `sql/ap-push-pilot.sql` por separado en staging. La instalación no encola avisos comerciales. No usar el proyecto principal para ensayar compras.
3. Desplegar la función `ap-push` (con su archivo `transport.mjs`). Su propia verificación valida los JWT de usuario mediante Supabase Auth y usa un secreto independiente para el programador. Si la verificación JWT de la pasarela está activada, los ticks no pueden autenticarse con el secreto personalizado; dejarla desactivada para esta función solamente, conservando sus comprobaciones internas.
4. En el piloto, la función crea un par VAPID en el servidor después de confirmar la cuenta de prueba, y lo cifra en Vault. Para un despliegue propio se pueden configurar en Edge Secrets: `AP_PUSH_VAPID_PUBLIC`, `AP_PUSH_VAPID_PRIVATE` (generados como par P-256 y persistidos para ese entorno), `AP_PUSH_CONTACT` (correo de contacto con prefijo mailto:), `AP_PUSH_APP_ORIGIN` (solo el origen HTTPS, sin ruta o slash final) y `AP_PUSH_TICK_SECRET` (al menos 32 bytes aleatorios). No guardar secretos ni credenciales en GitHub.
5. Solo para habilitar posteriormente avisos comerciales, configurar el ejecutor de staging para llamar una vez por minuto con POST a `/functions/v1/ap-push` con la cabecera `x-ap-push-tick`. Guardar el mismo secreto en Vault si se usa Supabase Cron + pg_net. El script adjunto no lo programa automáticamente. El ensayo individual no usa el programador: la función espera 6,5 s para que el administrador pueda salir a Inicio. La entrega y el banner dependen de los permisos y del sistema del teléfono.
6. Registrar solo los UUID de las cuentas de prueba en `ap_push_private.test_users`. Solo esas cuentas verán Enviar aviso de prueba. No alterar la app principal para probar.
7. En cada teléfono, activar el permiso, enviar el aviso de prueba y cerrar la app. Confirmar que aparece el banner y que su toque abre la app. Nada de esto equivale a la prueba con dispositivos reales si se ejecuta solo con mocks.
8. En staging, habilitar `business_enabled` únicamente para las pruebas con cuentas ficticias: confirmar registro, comprar, confirmar/preparar/despachar y simular crédito/comprobante. Verificar que una cuenta cliente distinta no recibe el aviso y que cerrar sesión lo desactiva en ese dispositivo. Comprobar eventos en Supabase sin leer payloads sensibles.
9. Para lanzar en producción, obtener aprobación separada, adaptar las comprobaciones al proyecto vigente, aplicar el SQL con el interruptor empresarial apagado, configurar secretos independientes y revisar el piloto con el administrador. Activar `business_enabled` solo después de validar. Para detener envíos comerciales sin tocar compras ni cuentas, apagar ese interruptor y detener el programador si procede. Los avisos anteriores no se reintentan después de 24 horas.

## Validaciones de código

- `node --check ap-push.js`, `node --check sw.js`, `node --check app.js`, `node tests/service-worker.test.mjs`.
- Instalar para las pruebas aisladas `@electric-sql/pglite@0.3.15` y `web-push@3.6.7` con npm en un directorio temporal. Usar `AP_TEST_DEPS=/ruta/pruebas node tests/notificaciones.test.mjs`.
- El esquema de pruebas con PGlite usa solo cuentas de ejemplo. No solicita permisos en teléfonos, no toca la base real ni envía avisos externos.

## Avisos en tiempo real para el dueño y primer ingreso

- `sql/ap-push-owner.sql` agrega el canal de avisos del dueño, apagado hasta elegir un único administrador verificado. El despliegue del canal no activa los avisos a clientes ni vuelve a enviar compras anteriores. Los eventos despiertan al servidor al confirmar la transacción; si un intento falla, la cola puede reintentarlo. El banner depende también del permiso y el modo de concentración del teléfono.
- `sql/ap-push-enrollment.sql` agrega un interruptor independiente para permitir la suscripción voluntaria al entrar por primera vez. Instalarlo no enciende la suscripción ni los avisos comerciales. Publicar el flujo del cliente y encender ese interruptor requieren aprobación separada.
- El diálogo de primer ingreso no abre permisos por sí solo ni impide comprar. Si el usuario no concede permiso, puede seguir y volver a activar los avisos desde su panel más adelante.
