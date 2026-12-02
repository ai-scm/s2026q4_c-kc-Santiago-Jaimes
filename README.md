# Laboratorio IAM: Keycloak con Federación de Google y Aplicación Node.js

Keycloak corriendo en local con Docker, un realm propio (`semillero`) con
cliente y roles, inicio de sesión federado con **Google** y una aplicación
"Hola Mundo" en Node.js que autentica a través de Keycloak con **OpenID
Connect (Authorization Code + PKCE)**.

---

## Requisitos Previos

- **Docker** y **Docker Compose**
- Cuenta activa en **Google Cloud Console**
- Node.js 20+ (solo si se quieren correr las pruebas de la app fuera de Docker)

---

## Qué se construyó

| Componente | Descripción |
|---|---|
| **Keycloak 26.4** | Imagen oficial `quay.io/keycloak/keycloak` en modo `start-dev`, con el volumen `./keycloak_data:/opt/keycloak/data` para persistir la configuración |
| **Realm `semillero`** | Creado automáticamente desde `keycloak/import/semillero-realm.json` |
| **Roles** | `usuario` (rol básico) y `admin` (acceso a la página de administración) |
| **Cliente `app-hola-mundo`** | Confidencial, solo con Standard Flow (Authorization Code) y PKCE `S256` obligatorio |
| **Identity Provider Google** | Federación con Google; un mapper asigna el rol `usuario` a quien entra con Google |
| **Usuario local `ana.prueba`** | Usuario de prueba con los roles `usuario` y `admin` |
| **App Hola Mundo** | Node.js (Express + `openid-client`): login, callback, página de tokens, página protegida por rol y cierre de sesión |

---

## Guía de Despliegue e Instalación

### 1. Registrar la aplicación en Google Cloud Console
Crear un cliente OAuth de tipo **Aplicación web** con esta URI de redireccionamiento autorizada:
```text
http://localhost:8080/realms/semillero/broker/google/endpoint
```
Si la app de Google es "Externa", agregar los correos de prueba en **Público > Usuarios de prueba**.


### 2. Configurar las variables de entorno
Desde la raíz del proyecto:
```bash
cp .env.example .env
sed -i "s/^APP_CLIENT_SECRET=.*/APP_CLIENT_SECRET=$(openssl rand -hex 24)/" .env
sed -i "s/^SESSION_SECRET=.*/SESSION_SECRET=$(openssl rand -hex 32)/" .env
nano .env    # pegar GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET
```
El archivo `.env` está en `.gitignore`: los secretos nunca se suben al repositorio.

### 3. Preparar el volumen de Keycloak
Keycloak corre dentro del contenedor con el usuario 1000 y necesita escribir su base de datos en `keycloak_data`:
```bash
mkdir -p keycloak_data && chmod 777 keycloak_data
```

### 4. Iniciar la infraestructura
```bash
docker compose up -d --build
docker compose logs -f keycloak
```
Esperar los mensajes `Realm 'semillero' imported` y `Keycloak 26.4.0 ... started`, y salir de los logs con `Ctrl+C`.

| Servicio | URL |
|---|---|
| App Hola Mundo | `http://localhost:3000` |
| Consola de administración de Keycloak | `http://localhost:8080/admin` (usuario `admin` / `admin`) |
| Configuración OIDC del realm | `http://localhost:8080/realms/semillero/.well-known/openid-configuration` |

---

## Verificación del Flujo de Autenticación

### Con Google
1. Navegar a `http://localhost:3000`.
2. Hacer clic en **Iniciar sesión con Google**. La app envía `kc_idp_hint=google` y Keycloak redirige directo a Google.
3. Elegir la cuenta de Google.
4. Keycloak crea el usuario en el realm (first broker login), le asigna el rol `usuario` y redirige a `http://localhost:3000/callback`.
5. La aplicación intercambia el código por los tokens, valida el ID Token y muestra **"Hola Mundo, \<usuario\>"**.

### Con el usuario local
1. Hacer clic en **Cerrar sesión** y luego en **Iniciar sesión con Keycloak**.
2. En la pantalla del realm, ingresar con `ana.prueba` / `Semillero2026`.
3. Abrir **Página de admin**: se permite porque `ana.prueba` tiene el rol `admin`. Un usuario de Google recibe **Acceso denegado**.
4. Hacer clic en **Cerrar sesión** para probar el cierre de sesión en la app y en Keycloak.

---

## Resultados

**Inicio de sesión con Google:** el usuario federado recibe el rol `usuario` mediante el mapper del Identity Provider.

<img width="1920" height="1080" alt="Captura desde 2026-12-02 11-54-30" src="https://github.com/user-attachments/assets/5f883131-3cd6-46ec-8468-ec8dc3ae242c" />


**Inicio de sesión con el usuario local `ana.prueba`:** tiene los roles `admin` y `usuario`.

<img width="1920" height="1080" alt="Captura desde 2026-12-02 11-54-58" src="https://github.com/user-attachments/assets/424c1688-6b4d-481c-b8ee-0d0b7b943282" />


**Autorización por rol:** `ana.prueba` puede ver la página de administración.

<img width="1920" height="1080" alt="Captura desde 2026-12-02 11-55-07" src="https://github.com/user-attachments/assets/f06931bd-9d42-442b-8490-f15256aede49" />



---

## Pruebas automáticas de la app
```bash
cd app && npm ci && npm test
```
Son 9 pruebas que recorren el flujo completo contra un proveedor OIDC simulado
(PKCE, `state`, `nonce`, validación del ID Token, roles y cierre de sesión), sin
necesidad de Keycloak ni de Google.

---

## Detener el entorno
```bash
docker compose down     # los datos se conservan en ./keycloak_data
```
