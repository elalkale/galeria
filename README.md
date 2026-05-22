# 📷 Galería de Álbumes — Node.js + Raspberry Pi 4

Visualizador de álbumes de fotos con backend Node.js, base de datos SQLite,
autenticación, subida de archivos reales, EXIF, thumbnails automáticos y más.

---

## Estructura del proyecto

```
galeria/
├── server.js          # Servidor Express (API REST)
├── db.js              # Inicialización SQLite
├── package.json
├── data/              # galeria.db + sessions.db (auto-generado)
├── uploads/           # Fotos subidas (auto-generado)
│   └── thumbs/        # Thumbnails WebP (auto-generado)
└── public/
    ├── index.html     # SPA frontend
    └── js/
        └── app.js     # Lógica frontend
```

---

## Requisitos previos (Raspberry Pi 4)

### 1 · Actualizar el sistema
```bash
sudo apt update && sudo apt upgrade -y
```

### 2 · Instalar Node.js 20 LTS
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # debe mostrar v20.x.x
npm -v
```

### 3 · Instalar dependencias nativas para sharp y sqlite3
```bash
sudo apt install -y \
  build-essential \
  libvips-dev \
  python3 \
  python3-pip \
  libsqlite3-dev
```

### 4 · (Opcional) Instalar libheif para soporte HEIC/HEIF
```bash
sudo apt install -y libheif-dev
```

---

## Instalación

```bash
# 1. Copia la carpeta al Pi (o clona desde tu repo)
scp -r galeria/ pi@<IP_PI>:/home/pi/

# 2. En el Pi, entra al directorio e instala dependencias
cd /home/pi/galeria
npm install

# 3. Arranca en modo desarrollo para probar
npm run dev

# 4. Abre en el navegador
http://<IP_PI>:3000
```

**Contraseña por defecto:** `galeria123`
Cámbiala en **Ajustes** una vez dentro.

---

## Ejecutar como servicio (arranque automático)

Instala PM2 para que la app arranque sola con el Pi:

```bash
# Instalar PM2 globalmente
sudo npm install -g pm2

# Iniciar la app con PM2
cd /home/pi/galeria
pm2 start server.js --name galeria

# Guardar para que arranque al reiniciar
pm2 save
pm2 startup   # sigue las instrucciones que imprime

# Comandos útiles
pm2 status          # ver estado
pm2 logs galeria    # ver logs en tiempo real
pm2 restart galeria # reiniciar
pm2 stop galeria    # parar
```

---

## Configuración con Nginx (recomendado)

Nginx actúa como proxy inverso y permite acceder por el puerto 80.

```bash
sudo apt install -y nginx

sudo nano /etc/nginx/sites-available/galeria
```

Contenido del archivo:
```nginx
server {
    listen 80;
    server_name _;          # o tu dominio/IP local

    client_max_body_size 200M;   # permite subir fotos grandes

    location / {
        proxy_pass         http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade    $http_upgrade;
        proxy_set_header   Connection 'upgrade';
        proxy_set_header   Host       $host;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 300s;    # para subidas largas
    }
}
```

```bash
# Activar el sitio y reiniciar Nginx
sudo ln -s /etc/nginx/sites-available/galeria /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

Ahora accede desde cualquier dispositivo de la red en:
```
http://<IP_PI>
```

Para encontrar la IP: `hostname -I`

---

## Variables de entorno (opcional)

Crea un archivo `.env` en la raíz del proyecto:

```env
PORT=3000
SESSION_SECRET=cambia-esto-por-algo-secreto-largo
```

Instala dotenv si lo usas:
```bash
npm install dotenv
```

Y añade al inicio de `server.js`:
```js
require('dotenv').config();
```

---

## API REST resumida

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET    | /api/auth/status | Comprueba si hay sesión |
| POST   | /api/auth/login  | Login con contraseña |
| POST   | /api/auth/logout | Cerrar sesión |
| POST   | /api/auth/change-password | Cambiar contraseña |
| GET    | /api/albums      | Listar todos los álbumes |
| POST   | /api/albums      | Crear álbum |
| GET    | /api/albums/:id  | Obtener álbum con fotos |
| PUT    | /api/albums/:id  | Editar nombre/descripción/tags |
| DELETE | /api/albums/:id  | Eliminar álbum y sus fotos |
| POST   | /api/albums/:id/photos | Subir fotos (multipart) |
| DELETE | /api/photos/:id  | Eliminar foto |
| PUT    | /api/photos/:id  | Editar tags de foto |
| POST   | /api/albums/:id/scan | Importar carpeta local del servidor |

---

## Notas sobre almacenamiento

- Las fotos se guardan en `uploads/` como archivos reales.
- Los thumbnails se generan automáticamente en `uploads/thumbs/` en formato WebP (400×400).
- Los metadatos (EXIF, tags, fechas) se guardan en SQLite en `data/galeria.db`.
- Para hacer backup: copia entera la carpeta `uploads/` y el archivo `data/galeria.db`.

---

## Rendimiento en Raspberry Pi 4

- El proceso de generación de thumbnails con `sharp` usa libvips nativo, muy eficiente en ARM.
- Se recomienda usar una **tarjeta microSD UHS-I clase 10** o mejor aún un **SSD via USB 3.0**.
- Para galerías grandes (>5000 fotos), considera montar el directorio `uploads/` en un disco externo.
