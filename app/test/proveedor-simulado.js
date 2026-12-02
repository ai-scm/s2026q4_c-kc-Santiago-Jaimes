// Proveedor OpenID Connect mínimo que imita a un realm de Keycloak.
// Solo para pruebas: inicia sesión automáticamente con el usuario indicado
// en login_hint y verifica PKCE, client_secret, redirect_uri y nonce.

import crypto from 'node:crypto';
import express from 'express';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

export const USUARIOS = {
  ana: {
    sub: '11111111-aaaa-4bbb-8ccc-000000000001',
    preferred_username: 'ana.prueba',
    name: 'Ana Prueba',
    email: 'ana.prueba@example.com',
    roles: ['default-roles-semillero', 'offline_access', 'usuario', 'admin'],
  },
  pedro: {
    sub: '22222222-aaaa-4bbb-8ccc-000000000002',
    preferred_username: 'pedro.google',
    name: 'Pedro <script>alert(1)</script>',
    email: 'pedro@gmail.com',
    roles: ['default-roles-semillero', 'usuario'],
  },
};

export async function iniciarProveedor({ clientId, clientSecret, realm = 'semillero' }) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'prueba', alg: 'RS256', use: 'sig' };
  const codigos = new Map();
  const registro = { autorizaciones: [], cierres: [] };

  const app = express();
  app.use(express.urlencoded({ extended: false }));
  const base = `/realms/${realm}`;
  let issuer;

  app.get(`${base}/.well-known/openid-configuration`, (req, res) => {
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
      token_endpoint: `${issuer}/protocol/openid-connect/token`,
      jwks_uri: `${issuer}/protocol/openid-connect/certs`,
      end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
    });
  });

  app.get(`${base}/protocol/openid-connect/certs`, (req, res) => res.json({ keys: [jwk] }));

  app.get(`${base}/protocol/openid-connect/auth`, (req, res) => {
    const q = req.query;
    registro.autorizaciones.push(q);
    if (q.client_id !== clientId || q.response_type !== 'code' || q.code_challenge_method !== 'S256') {
      return res.status(400).send('solicitud de autorización inválida');
    }
    const usuario = USUARIOS[q.login_hint || 'ana'];
    const codigo = crypto.randomUUID();
    codigos.set(codigo, { usuario, nonce: q.nonce, challenge: q.code_challenge, redirectUri: q.redirect_uri });
    const destino = new URL(q.redirect_uri);
    destino.searchParams.set('code', codigo);
    destino.searchParams.set('state', q.state);
    destino.searchParams.set('iss', issuer);
    res.redirect(destino.href);
  });

  app.post(`${base}/protocol/openid-connect/token`, async (req, res) => {
    const b = req.body;
    let [id, secreto] = [b.client_id, b.client_secret];
    const basic = req.headers.authorization?.match(/^Basic (.+)$/);
    if (basic) [id, secreto] = Buffer.from(basic[1], 'base64').toString().split(':').map(decodeURIComponent);
    if (id !== clientId || secreto !== clientSecret) return res.status(401).json({ error: 'invalid_client' });

    const datos = codigos.get(b.code);
    codigos.delete(b.code); // un código solo sirve una vez
    if (!datos || datos.redirectUri !== b.redirect_uri) return res.status(400).json({ error: 'invalid_grant' });
    const challenge = crypto.createHash('sha256').update(b.code_verifier || '').digest('base64url');
    if (challenge !== datos.challenge) return res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE' });

    const { usuario } = datos;
    const firmar = (claims) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'prueba' })
        .setIssuer(issuer)
        .setIssuedAt()
        .setExpirationTime('5m')
        .setSubject(usuario.sub)
        .sign(privateKey);

    res.json({
      token_type: 'Bearer',
      expires_in: 300,
      access_token: await firmar({ azp: clientId, aud: 'account', realm_access: { roles: usuario.roles }, scope: 'openid profile email' }),
      id_token: await firmar({
        aud: clientId,
        azp: clientId,
        nonce: datos.nonce,
        preferred_username: usuario.preferred_username,
        name: usuario.name,
        email: usuario.email,
        email_verified: true,
      }),
    });
  });

  app.get(`${base}/protocol/openid-connect/logout`, (req, res) => {
    registro.cierres.push(req.query);
    res.redirect(req.query.post_logout_redirect_uri || '/');
  });

  const servidor = await new Promise((resolver) => {
    const s = app.listen(0, '127.0.0.1', () => resolver(s));
  });
  issuer = `http://127.0.0.1:${servidor.address().port}${base}`;
  return { issuer, registro, cerrar: () => new Promise((r) => servidor.close(r)) };
}
