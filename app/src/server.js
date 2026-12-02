// App dummy "Hola Mundo" protegida con Keycloak.
//
// Flujo: OpenID Connect Authorization Code + PKCE (cliente confidencial).
//
//   1. /login     -> redirige al navegador a Keycloak con state, nonce y code_challenge
//   2. Keycloak   -> el usuario se autentica (usuario local o Google)
//   3. /callback  -> Keycloak devuelve un "code"; la app lo cambia por tokens
//                    en el token endpoint (canal servidor a servidor, con client_secret)
//   4. /          -> muestra "Hola Mundo, <usuario>" con los datos del ID token
//   5. /logout    -> cierra la sesión local y la de Keycloak (RP-initiated logout)

import crypto from 'node:crypto';
import express from 'express';
import session from 'express-session';
import * as oidc from 'openid-client';

import { config, rutas } from './config.js';
import { paginaAdmin, paginaError, paginaHola, paginaInicio, paginaPerfil } from './vistas.js';

// --- Descubrimiento del proveedor OIDC ------------------------------------
// Keycloak tarda unos segundos en arrancar: la configuración se descubre la
// primera vez que se necesita y, si falla, se reintenta en la siguiente petición.
let configuracionOidc;

async function obtenerConfiguracionOidc() {
  if (!configuracionOidc) {
    const opciones = {};
    if (new URL(config.issuer).protocol === 'http:') {
      // Solo para desarrollo local: Keycloak en start-dev sirve por HTTP
      opciones.execute = [oidc.allowInsecureRequests];
    }
    configuracionOidc = oidc
      .discovery(new URL(config.issuer), config.clientId, config.clientSecret, undefined, opciones)
      .catch((error) => {
        configuracionOidc = undefined;
        throw error;
      });
  }
  return configuracionOidc;
}

// Decodifica el payload de un JWT sin verificar la firma. Solo se usa para
// mostrar el access token, que la app recibió directamente del token
// endpoint de Keycloak; el ID token sí lo valida openid-client.
function decodificarJwt(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return {};
  }
}

function usuarioDesdeTokens(tokens) {
  const idTokenClaims = tokens.claims();
  const accessTokenClaims = decodificarJwt(tokens.access_token);
  const username = idTokenClaims.preferred_username || idTokenClaims.sub;
  return {
    nombre: idTokenClaims.name || idTokenClaims.given_name || username,
    username,
    email: idTokenClaims.email,
    sub: idTokenClaims.sub,
    roles: (accessTokenClaims.realm_access?.roles || []).filter(
      (rol) => !rol.startsWith('default-roles-') && !['offline_access', 'uma_authorization'].includes(rol),
    ),
    inicioSesion: new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' }),
    idTokenClaims,
    accessTokenClaims,
    idToken: tokens.id_token,
  };
}

// --- App -----------------------------------------------------------------
export function crearApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    session({
      name: 'hola_mundo_sid',
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: 'lax', secure: config.appUrl.startsWith('https://') },
    }),
  );

  const requiereSesion = (req, res, next) => (req.session.usuario ? next() : res.redirect('/login'));

  app.get('/', (req, res) => {
    res.send(req.session.usuario ? paginaHola(req.session.usuario) : paginaInicio());
  });

  // 1. Inicio del flujo: se generan state, nonce y el par PKCE y se guardan en la sesión
  app.get('/login', async (req, res, next) => {
    try {
      const configuracion = await obtenerConfiguracionOidc();
      const codeVerifier = oidc.randomPKCECodeVerifier();
      const parametros = {
        redirect_uri: rutas.redirectUri,
        scope: config.scopes,
        code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
        code_challenge_method: 'S256',
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
      };
      // kc_idp_hint le dice a Keycloak que salte su pantalla y vaya directo a Google
      if (req.query.idp === 'google') parametros.kc_idp_hint = config.aliasGoogle;

      req.session.flujo = { codeVerifier, state: parametros.state, nonce: parametros.nonce };
      req.session.save((error) =>
        error ? next(error) : res.redirect(oidc.buildAuthorizationUrl(configuracion, parametros).href),
      );
    } catch (error) {
      next(error);
    }
  });

  // 3. Keycloak redirige aquí con ?code=...&state=...
  app.get(rutas.callback, async (req, res, next) => {
    const flujo = req.session.flujo;
    if (req.query.error) {
      return res
        .status(400)
        .send(paginaError('Keycloak rechazó el inicio de sesión', `${req.query.error}: ${req.query.error_description || ''}`));
    }
    if (!flujo) {
      return res.status(400).send(paginaError('Sesión no encontrada', 'Inicie sesión de nuevo desde la página principal.'));
    }
    try {
      const configuracion = await obtenerConfiguracionOidc();
      const urlActual = new URL(req.originalUrl, config.appUrl);
      // Valida state, nonce, PKCE y la firma, el emisor, la audiencia y la
      // vigencia del ID token
      const tokens = await oidc.authorizationCodeGrant(configuracion, urlActual, {
        pkceCodeVerifier: flujo.codeVerifier,
        expectedState: flujo.state,
        expectedNonce: flujo.nonce,
        idTokenExpected: true,
      });
      const usuario = usuarioDesdeTokens(tokens);
      // Nueva sesión tras autenticar (evita fijación de sesión)
      req.session.regenerate((error) => {
        if (error) return next(error);
        req.session.usuario = usuario;
        req.session.save((err) => (err ? next(err) : res.redirect('/')));
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/perfil', requiereSesion, (req, res) => res.send(paginaPerfil(req.session.usuario)));

  // Ejemplo de autorización por rol
  app.get('/admin', requiereSesion, (req, res) => {
    if (!req.session.usuario.roles.includes('admin')) {
      return res
        .status(403)
        .send(paginaError('Acceso denegado', 'Esta página requiere el rol "admin" en el realm.'));
    }
    res.send(paginaAdmin(req.session.usuario));
  });

  // 5. Cierra la sesión local y la de Keycloak
  app.get('/logout', async (req, res, next) => {
    const idToken = req.session.usuario?.idToken;
    req.session.destroy(async (error) => {
      if (error) return next(error);
      res.clearCookie('hola_mundo_sid');
      try {
        const configuracion = await obtenerConfiguracionOidc();
        const url = oidc.buildEndSessionUrl(configuracion, {
          post_logout_redirect_uri: rutas.postLogoutRedirectUri,
          ...(idToken ? { id_token_hint: idToken } : { client_id: config.clientId }),
        });
        res.redirect(url.href);
      } catch {
        res.redirect('/');
      }
    });
  });

  app.get('/salud', (req, res) => res.json({ estado: 'ok' }));

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    const id = crypto.randomUUID().slice(0, 8);
    console.error(`[${id}]`, error);
    const detalle =
      error?.cause?.code === 'ECONNREFUSED' || error?.code === 'ECONNREFUSED'
        ? `No se pudo conectar con Keycloak en ${config.issuer}. ¿Está corriendo?`
        : `${error.message} (referencia ${id})`;
    res.status(500).send(paginaError('Error en el inicio de sesión', detalle));
  });

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  crearApp().listen(config.puerto, () => {
    console.log(`App Hola Mundo en ${config.appUrl}`);
    console.log(`Keycloak (issuer): ${config.issuer} | cliente: ${config.clientId}`);
  });
}
