// Plantillas HTML de la app. Todo dato del usuario pasa por escapar().

export function escapar(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const ESTILOS = `
  body { font-family: system-ui, sans-serif; background: #f4f6f8; color: #1f2933; margin: 0; }
  main { max-width: 760px; margin: 48px auto; background: #fff; padding: 32px 40px;
         border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,.08); }
  h1 { margin-top: 0; }
  .botones { display: flex; gap: 12px; flex-wrap: wrap; margin: 24px 0; }
  a.boton { display: inline-block; padding: 10px 18px; border-radius: 6px; text-decoration: none;
            color: #fff; background: #2563eb; font-weight: 600; }
  a.boton.google { background: #db4437; }
  a.boton.secundario { background: #4b5563; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  th, td { text-align: left; padding: 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  th { width: 35%; color: #4b5563; }
  pre { background: #111827; color: #e5e7eb; padding: 16px; border-radius: 6px; overflow-x: auto; font-size: 13px; }
  .rol { display: inline-block; background: #e0e7ff; color: #3730a3; padding: 2px 8px;
         border-radius: 10px; margin: 2px; font-size: 13px; }
  .aviso { background: #fef3c7; padding: 12px 16px; border-radius: 6px; }
  footer { margin-top: 32px; font-size: 13px; color: #6b7280; }
`;

function pagina(titulo, contenido) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapar(titulo)}</title>
  <style>${ESTILOS}</style>
</head>
<body>
  <main>
    ${contenido}
    <footer>App Hola Mundo - Semillero Keycloak (OpenID Connect, Authorization Code + PKCE)</footer>
  </main>
</body>
</html>`;
}

export function paginaInicio() {
  return pagina('App Hola Mundo', `
    <h1>App Hola Mundo</h1>
    <p>Esta aplicación no guarda contraseñas: delega el inicio de sesión en Keycloak,
       que a su vez puede delegarlo en Google.</p>
    <div class="botones">
      <a class="boton" href="/login">Iniciar sesión con Keycloak</a>
      <a class="boton google" href="/login?idp=google">Iniciar sesión con Google</a>
    </div>
    <p>El primer botón abre la pantalla de login del realm, donde también aparece
       Google. El segundo usa <code>kc_idp_hint</code> para ir directo a Google.</p>`);
}

function filaRoles(roles) {
  if (!roles.length) return '<em>sin roles de realm</em>';
  return roles.map((r) => `<span class="rol">${escapar(r)}</span>`).join(' ');
}

export function paginaHola(usuario) {
  return pagina(`Hola Mundo, ${usuario.nombre}`, `
    <h1>Hola Mundo, ${escapar(usuario.nombre)}</h1>
    <table>
      <tr><th>Usuario (preferred_username)</th><td>${escapar(usuario.username)}</td></tr>
      <tr><th>Correo</th><td>${escapar(usuario.email || '-')}</td></tr>
      <tr><th>Identificador (sub)</th><td>${escapar(usuario.sub)}</td></tr>
      <tr><th>Roles del realm</th><td>${filaRoles(usuario.roles)}</td></tr>
      <tr><th>Sesión iniciada</th><td>${escapar(usuario.inicioSesion)}</td></tr>
    </table>
    <div class="botones">
      <a class="boton secundario" href="/perfil">Ver tokens</a>
      <a class="boton secundario" href="/admin">Página de admin (rol admin)</a>
      <a class="boton" href="/logout">Cerrar sesión</a>
    </div>`);
}

export function paginaPerfil(usuario) {
  return pagina('Tokens', `
    <h1>Tokens de la sesión</h1>
    <p>Claims del <strong>ID token</strong> (identidad del usuario, validado por la app):</p>
    <pre>${escapar(JSON.stringify(usuario.idTokenClaims, null, 2))}</pre>
    <p>Claims del <strong>access token</strong> (lo que la app puede hacer; aquí
       vienen los roles en <code>realm_access.roles</code>):</p>
    <pre>${escapar(JSON.stringify(usuario.accessTokenClaims, null, 2))}</pre>
    <div class="botones"><a class="boton secundario" href="/">Volver</a></div>`);
}

export function paginaAdmin(usuario) {
  return pagina('Admin', `
    <h1>Página de administración</h1>
    <p>${escapar(usuario.nombre)} puede ver esta página porque tiene el rol <span class="rol">admin</span>.</p>
    <div class="botones"><a class="boton secundario" href="/">Volver</a></div>`);
}

export function paginaError(titulo, detalle) {
  return pagina(titulo, `
    <h1>${escapar(titulo)}</h1>
    <p class="aviso">${escapar(detalle)}</p>
    <div class="botones"><a class="boton secundario" href="/">Volver al inicio</a></div>`);
}
