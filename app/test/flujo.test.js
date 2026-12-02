// Prueba de punta a punta del flujo Authorization Code + PKCE contra un
// proveedor OIDC simulado con la misma estructura de URLs que Keycloak.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { iniciarProveedor } from './proveedor-simulado.js';

const CLIENTE = { clientId: 'app-hola-mundo', clientSecret: 'secreto-de-prueba' };
let proveedor;
let servidorApp;
let appUrl;

before(async () => {
  proveedor = await iniciarProveedor(CLIENTE);
  // La app lee su configuración del entorno al importarse
  process.env.KEYCLOAK_ISSUER = proveedor.issuer;
  process.env.APP_CLIENT_ID = CLIENTE.clientId;
  process.env.APP_CLIENT_SECRET = CLIENTE.clientSecret;
  process.env.SESSION_SECRET = 'sesion-de-prueba';
  const puerto = 3300 + Math.floor(Math.random() * 500);
  process.env.APP_URL = `http://localhost:${puerto}`;
  appUrl = process.env.APP_URL;
  const { crearApp } = await import('../src/server.js');
  servidorApp = await new Promise((r) => {
    const s = crearApp().listen(puerto, () => r(s));
  });
});

after(async () => {
  await new Promise((r) => servidorApp.close(r));
  await proveedor.cerrar();
});

// Navegador mínimo: sigue redirecciones a mano y guarda la cookie de la app
function navegador() {
  let cookie = '';
  return {
    async get(url) {
      const respuesta = await fetch(url, { redirect: 'manual', headers: cookie && url.startsWith(appUrl) ? { cookie } : {} });
      const nueva = respuesta.headers.get('set-cookie');
      if (nueva && url.startsWith(appUrl)) cookie = nueva.split(';')[0];
      return { estado: respuesta.status, destino: respuesta.headers.get('location'), cuerpo: await respuesta.text() };
    },
    async iniciarSesion(usuario = 'ana', ruta = '/login') {
      const login = await this.get(appUrl + ruta);
      assert.equal(login.estado, 302);
      const auth = new URL(login.destino);
      auth.searchParams.set('login_hint', usuario);
      const vuelta = await this.get(auth.href);
      assert.equal(vuelta.estado, 302);
      const callback = await this.get(vuelta.destino);
      return { login, auth, callback };
    },
  };
}

describe('flujo de inicio de sesión', () => {
  test('sin sesión muestra los botones de login', async () => {
    const r = await navegador().get(`${appUrl}/`);
    assert.equal(r.estado, 200);
    assert.match(r.cuerpo, /Iniciar sesión con Keycloak/);
    assert.match(r.cuerpo, /Iniciar sesión con Google/);
  });

  test('/login redirige a Keycloak con Authorization Code + PKCE', async () => {
    const { auth } = await navegador().iniciarSesion();
    const p = auth.searchParams;
    assert.equal(auth.origin + auth.pathname, `${proveedor.issuer}/protocol/openid-connect/auth`);
    assert.equal(p.get('response_type'), 'code');
    assert.equal(p.get('client_id'), 'app-hola-mundo');
    assert.equal(p.get('redirect_uri'), `${appUrl}/callback`);
    assert.equal(p.get('scope'), 'openid profile email');
    assert.equal(p.get('code_challenge_method'), 'S256');
    assert.ok(p.get('code_challenge') && p.get('state') && p.get('nonce'));
    assert.equal(p.get('kc_idp_hint'), null);
  });

  test('el botón de Google agrega kc_idp_hint=google', async () => {
    const { auth } = await navegador().iniciarSesion('pedro', '/login?idp=google');
    assert.equal(auth.searchParams.get('kc_idp_hint'), 'google');
  });

  test('después del callback muestra "Hola Mundo, <usuario>"', async () => {
    const nav = navegador();
    const { callback } = await nav.iniciarSesion('ana');
    assert.equal(callback.estado, 302);
    assert.equal(callback.destino, '/');

    const inicio = await nav.get(`${appUrl}/`);
    assert.match(inicio.cuerpo, /<h1>Hola Mundo, Ana Prueba<\/h1>/);
    assert.match(inicio.cuerpo, /ana\.prueba@example\.com/);
    assert.match(inicio.cuerpo, /class="rol">admin</);
    assert.doesNotMatch(inicio.cuerpo, /default-roles-semillero/);

    const perfil = await nav.get(`${appUrl}/perfil`);
    assert.match(perfil.cuerpo, /realm_access/);
  });

  test('la página de admin exige el rol admin', async () => {
    const ana = navegador();
    await ana.iniciarSesion('ana');
    assert.equal((await ana.get(`${appUrl}/admin`)).estado, 200);

    const pedro = navegador();
    await pedro.iniciarSesion('pedro');
    const r = await pedro.get(`${appUrl}/admin`);
    assert.equal(r.estado, 403);
  });

  test('escapa el HTML de los datos del usuario', async () => {
    const nav = navegador();
    await nav.iniciarSesion('pedro');
    const r = await nav.get(`${appUrl}/`);
    assert.doesNotMatch(r.cuerpo, /<script>alert/);
    assert.match(r.cuerpo, /Hola Mundo, Pedro &lt;script&gt;/);
  });

  test('rechaza un callback con state alterado', async () => {
    const nav = navegador();
    const login = await nav.get(`${appUrl}/login`);
    const vuelta = await nav.get(login.destino);
    const alterado = new URL(vuelta.destino);
    alterado.searchParams.set('state', 'otro-state');
    const r = await nav.get(alterado.href);
    assert.equal(r.estado, 500);
    assert.match(r.cuerpo, /Error en el inicio de sesión/);
    assert.match((await nav.get(`${appUrl}/`)).cuerpo, /Iniciar sesión con Keycloak/);
  });

  test('las páginas privadas sin sesión redirigen al login', async () => {
    const r = await navegador().get(`${appUrl}/perfil`);
    assert.equal(r.estado, 302);
    assert.equal(r.destino, '/login');
  });

  test('/logout cierra la sesión local y la de Keycloak', async () => {
    const nav = navegador();
    await nav.iniciarSesion('ana');
    const r = await nav.get(`${appUrl}/logout`);
    assert.equal(r.estado, 302);
    const salida = new URL(r.destino);
    assert.equal(salida.origin + salida.pathname, `${proveedor.issuer}/protocol/openid-connect/logout`);
    assert.equal(salida.searchParams.get('post_logout_redirect_uri'), `${appUrl}/`);
    assert.ok(salida.searchParams.get('id_token_hint'));
    assert.match((await nav.get(`${appUrl}/`)).cuerpo, /Iniciar sesión con Keycloak/);
  });
});
