// Configuración de la app, tomada de variables de entorno (ver ../.env.example).

const entorno = (nombre, defecto) => {
  const valor = process.env[nombre];
  return valor === undefined || valor === '' ? defecto : valor;
};

const keycloakUrl = entorno('KEYCLOAK_URL', 'http://localhost:8080').replace(/\/$/, '');
const realm = entorno('KEYCLOAK_REALM', 'semillero');

export const config = {
  puerto: Number(entorno('PORT', '3000')),
  // URL pública de la app: debe coincidir con la Redirect URI registrada en Keycloak
  appUrl: entorno('APP_URL', 'http://localhost:3000').replace(/\/$/, ''),
  // Issuer del realm: Keycloak publica su configuración en
  // <issuer>/.well-known/openid-configuration
  issuer: entorno('KEYCLOAK_ISSUER', `${keycloakUrl}/realms/${realm}`),
  clientId: entorno('APP_CLIENT_ID', 'app-hola-mundo'),
  clientSecret: entorno('APP_CLIENT_SECRET', 'cambiar-este-secreto'),
  sessionSecret: entorno('SESSION_SECRET', 'cambiar-este-secreto-de-sesion'),
  // Alias del Identity Provider de Google en Keycloak (para el botón directo)
  aliasGoogle: entorno('KEYCLOAK_GOOGLE_ALIAS', 'google'),
  scopes: 'openid profile email',
};

export const rutas = {
  callback: '/callback',
  redirectUri: `${config.appUrl}/callback`,
  postLogoutRedirectUri: `${config.appUrl}/`,
};
