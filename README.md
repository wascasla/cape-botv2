# 🤖 Cape-Bot v2 - Knowledge Suite & Chatbot RAG

¡Bienvenido a **Cape-Bot v2**! Una suite premium y moderna de recuperación de información y generación asistida por IA (RAG - *Retrieval-Augmented Generation*). Este sistema está diseñado para indexar de manera recursiva portales web oficiales y procesar diversos formatos de archivos (PDF, TXT, HTML) con el fin de alimentar un chatbot interactivo inteligente y un widget embebible flotante para cualquier sitio web corporativo.

---

## 🌟 Características Principales

*   **🕷️ Rastreador Web Inteligente (Web Scraper):** Crawling recursivo con profundidad configurable (Nivel 0, 1 y 2). Utiliza **Playwright** con un navegador Chromium headless para renderizar correctamente aplicaciones de página única (SPA) construidas con React, Vue o Angular, así como para sortear protecciones de Cloudflare. Incluye un fingerprint de navegador realista y un tiempo de espera de cortesía (`sleep`) para no saturar los sitios web.
*   **📄 Procesador de Archivos Robusto:** Ingestión de archivos PDF, TXT, MD y HTML a través de payloads JSON codificados en Base64, garantizando una compatibilidad del 100% en entornos Windows y Linux sin depender de subidas de archivos *multipart* inestables.
*   **🧠 Búsqueda Semántica Vectorial con PostgreSQL + `pgvector`:**
    *   Genera embeddings vectoriales de 1536 dimensiones (utilizando el modelo de última generación de OpenAI `text-embedding-3-small` a través de OpenRouter).
    *   Indexación de vectores mediante un índice de alta velocidad **IVFFlat** para búsquedas de similitud de coseno instantáneas.
*   **⚡ Modo de Tolerancia a Fallos (Keyword Fallback):** Si no hay una clave API configurada o el servicio externo falla, Cape-Bot cambia automáticamente a un motor de búsqueda local por palabras clave estilo TF-IDF para continuar respondiendo y citando de forma precisa.
*   **⏰ Planificador de Sincronización en Segundo Plano (Scheduler):** Automatiza el escaneo periódico de los sitios web indexados, detecta cambios mediante hashes SHA-256 de texto limpio, y regenera los fragmentos y embeddings de forma transparente si hay modificaciones.
*   **💬 Consola de Administración Premium (UI/UX):** Una interfaz deslumbrante construida en React + Vite que cuenta con:
    *   **Dashboard de Base de Conocimientos:** Para administrar, indexar y eliminar fuentes en tiempo real.
    *   **Consola de Logs Interactiva:** Historial en vivo del Scheduler y procesos de scraping.
    *   **Personalizador de Widget:** Diseña visualmente tu burbuja de chat flotante (títulos, colores, textos de bienvenida) y copia el tag script de integración con un clic.
    *   **Prueba de Chat en Vivo:** Chatea directamente con el bot y visualiza citas interactivas a las fuentes de datos exactas en tiempo real.

---

## 📁 Estructura del Proyecto

El proyecto está organizado en dos componentes principales desacoplados:

```text
cape-botv2/
├── backend/                 # Servidor API Express y Lógica RAG
│   ├── data/                # Carpeta de almacenamiento para archivos subidos
│   ├── widget/              # Archivos estáticos del widget inyectable (JS, CSS, Demo)
│   ├── db.js                # Conectividad a PostgreSQL + pgvector y esquemas
│   ├── embedder.js          # Conexión con la API de embeddings de OpenRouter
│   ├── parser.js            # Extractor y fragmentador (chunking) de archivos PDF/TXT/HTML
│   ├── rag.js               # Búsqueda semántica, fallback de palabras clave y generación de chat
│   ├── scheduler.js         # Planificador de sincronizaciones en segundo plano
│   ├── scraper.js           # Scraper Playwright (headless browser) y crawler recursivo
│   └── server.js            # Punto de entrada Express y endpoints REST
├── frontend/                # Aplicación de Administración (React + Vite)
│   ├── src/
│   │   ├── App.jsx          # Panel principal de administración, chat y configurador
│   │   ├── index.css        # Estilos premium, animaciones, variables HSL y glassmorphism
│   │   └── main.jsx         # Punto de arranque React
│   └── vite.config.js       # Configuración del empaquetador Vite
└── .env.example             # Plantilla de variables de entorno global
```

---

## 🛠️ Requisitos Previos

Asegúrate de tener instalados los siguientes componentes en tu máquina:

1.  **Node.js** (Versión 18 o superior recomendada).
2.  **PostgreSQL** (Versión 12 o superior) con la extensión **`pgvector`** instalada y configurada en tu servidor de base de datos.
    > [!TIP]
    > En Windows, puedes instalar pgvector descargando el instalador oficial o habilitándolo si usas entornos Dockerizados de PostgreSQL.

---

## 🚀 Guía de Instalación y Configuración

### Paso 1: Configurar la Base de Datos

Inicia sesión en tu terminal de PostgreSQL y crea la base de datos para el proyecto:

```sql
CREATE DATABASE cape_bot;
```

*(La base de datos debe soportar vectores. El servidor de Cape-Bot intentará inicializar de manera automática la extensión `CREATE EXTENSION IF NOT EXISTS vector;` y el esquema de tablas en el primer inicio. Asegúrate de que el usuario de PostgreSQL tenga privilegios de superusuario o de creación de extensiones).*

### Paso 2: Configurar las Variables de Entorno

1.  Dirígete a la carpeta `backend/` y haz una copia de `.env.example` renombrándola a `.env`:
    ```bash
    cp backend/.env.example backend/.env
    ```
2.  Abre el archivo `backend/.env` y completa tus credenciales locales de PostgreSQL y tu clave de OpenRouter:

```env
PORT=3001
OPENROUTER_API_KEY=tu_clave_api_de_openrouter_aquí

PG_HOST=localhost
PG_PORT=5432
PG_DATABASE=cape_bot
PG_USER=tu_usuario_postgres
PG_PASSWORD=tu_contraseña_postgres
```

---

### Paso 3: Instalar Dependencias y Arrancar el Sistema

Puedes iniciar ambos módulos de forma independiente abriendo dos terminales distintas:

#### Opción A: Levantar el Backend (Puerto 3001)
```bash
cd backend
npm install
npx playwright install chromium
npm run dev
```
> [!IMPORTANT]
> El comando `npx playwright install chromium` solo necesita ejecutarse **una vez** para descargar los binarios del navegador Chromium que usa el scraper. En ejecuciones posteriores, basta con `npm run dev`.
Verás un mensaje confirmando la inicialización del esquema y el arranque del servidor:
`🚀 Cape-Bot v2 Server running on http://localhost:3001`

#### Opción B: Levantar el Frontend (React - Puerto 5173)
```bash
cd frontend
npm install
npm run dev
```
Abre en tu navegador la dirección indicada en la terminal (usualmente `http://localhost:5173`) para interactuar con la Suite de Administración.

---

## 🔌 Integración de la Burbuja de Chat (Widget Web)

Uno de los puntos más potentes de **Cape-Bot v2** es la capacidad de inyectar el chatbot en cualquier página externa mediante un simple fragmento de código HTML.

### 📝 Cómo integrarlo en tu sitio:
Pega el siguiente tag `<script>` justo antes del cierre de la etiqueta `</body>` en tu HTML:

```html
<script 
  src="http://localhost:3001/widget/chat-widget.js" 
  data-title="Asistente de Empleo" 
  data-color="#0ea5e9" 
  data-welcome="¡Hola! Soy tu asistente de Cape-Bot. ¿En qué puedo ayudarte sobre los servicios oficiales?">
</script>
```

### ⚙️ Atributos del Script Personalizables:
*   `data-title`: El nombre que aparecerá en la barra superior de la ventana de chat.
*   `data-color`: El color hexadecimal que define el tema (botones, burbujas de mensaje del bot, iconos).
*   `data-welcome`: El saludo amigable que iniciará la conversación una vez que el usuario abra el widget.

El widget es completamente responsive, interactúa directamente con la API del backend, cuenta con soporte para Markdown y mantiene una estética moderna de cristal translúcido que se adapta a cualquier web corporativa.

---

## 🤖 Modelos de IA Recomendados

Cape-Bot v2 permite ajustar los modelos desde el backend o la pestaña de ajustes de la interfaz:
*   **Modelo de Chat predeterminado:** `minimax/minimax-m2.5` a través de OpenRouter (altísima relación costo/beneficio y respuestas en español excepcionales).
*   **Modelo de Embeddings predeterminado:** `openai/text-embedding-3-small` (1536 dimensiones, sumamente preciso para RAG).

---

## 🛡️ Licencia e Información de Desarrollo

Este sistema ha sido desarrollado bajo estrictas buenas prácticas de rendimiento y arquitectura desacoplada para la gestión eficiente de datos. Desarrollado con ❤️ para la optimización de procesos de información oficial.
