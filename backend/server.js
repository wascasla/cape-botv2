import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import crypto from 'crypto';

import { db, initDb } from './db.js';
import { syncSource, syncAllSources, startScheduler, stopScheduler } from './scheduler.js';
import { parseTextFile, parsePdfFile, parseHtmlFile, chunkText } from './parser.js';
import { generateChatResponse } from './rag.js';
import { embedAndStoreChunks } from './embedder.js';

// Load environmental variables
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

// Initialize Database (Await schema creation to prevent race conditions with logs/scheduler)
try {
  await initDb();
} catch (err) {
  console.error('❌ No se pudo iniciar el servidor debido a un fallo en la base de datos.');
  process.exit(1);
}

// Middlewares
app.use(cors());
app.use(express.json({ limit: '50mb' })); // Increase body size limit for base64 file uploads
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Ensure upload directory exists
const uploadsDir = path.join(__dirname, 'data', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// ----------------------------------------------------
// API ENDPOINTS
// ----------------------------------------------------

// GET /api/sources - Get list of all sources
app.get('/api/sources', async (req, res) => {
  try {
    const sources = await db.getSources();
    res.json({ success: true, sources });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/sources/web - Add and trigger crawl for a website
app.post('/api/sources/web', async (req, res) => {
  const { url, maxDepth } = req.body;
  
  if (!url) {
    return res.status(400).json({ success: false, error: 'La URL es requerida.' });
  }

  try {
    // Validate URL format
    new URL(url);
  } catch (e) {
    return res.status(400).json({ success: false, error: 'El formato de la URL es inválido.' });
  }

  try {
    // Check if source already exists
    const sources = await db.getSources();
    const existing = sources.find(s => s.url === url);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Esta página web ya está registrada.' });
    }

    const newSource = await db.addSource({
      type: 'web',
      title: new URL(url).hostname,
      url: url,
      maxDepth: parseInt(maxDepth || 1),
      status: 'pending'
    });

    await db.addLog(`Nueva web registrada: ${url}. Iniciando rastreo en segundo plano.`, 'info');

    // Run sync in the background asynchronously so we don't block the HTTP response
    syncSource(newSource).catch(err => {
      console.error('Async sync error for web source:', err);
    });

    res.status(201).json({ success: true, source: newSource });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/sources/file - Upload, parse and chunk a PDF/TXT/MD file
// Uses JSON base64 body parser to ensure 100% cross-platform reliability on Windows
app.post('/api/sources/file', async (req, res) => {
  const { filename, fileData, fileType } = req.body; // fileData in base64 format

  if (!filename || !fileData) {
    return res.status(400).json({ success: false, error: 'Nombre de archivo y datos requeridos.' });
  }

  const filePath = path.join(uploadsDir, filename);
  
  try {
    // Write file to disk
    const buffer = Buffer.from(fileData, 'base64');
    fs.writeFileSync(filePath, buffer);
    
    // Check if source already exists
    const sources = await db.getSources();
    const existing = sources.find(s => s.filePath === filePath);
    if (existing) {
      // Clean up duplicates by removing old chunks
      await db.deleteSource(existing.id);
    }

    // Add source entry to database
    const newSource = await db.addSource({
      type: 'file',
      title: filename,
      filePath: filePath,
      status: 'indexing'
    });

    await db.addLog(`Iniciando extracción y segmentación de archivo: ${filename}`, 'info');

    let parseResult;
    if (filename.toLowerCase().endsWith('.pdf')) {
      parseResult = await parsePdfFile(filePath);
    } else if (filename.toLowerCase().endsWith('.html') || filename.toLowerCase().endsWith('.htm')) {
      parseResult = await parseHtmlFile(filePath);
    } else {
      parseResult = await parseTextFile(filePath);
    }

    // Chunk text content
    const chunks = chunkText(parseResult.text, {
      title: parseResult.title,
      filePath: filePath
    });

    // Save to Database
    await db.saveChunks(newSource.id, chunks);
    
    const updatedSource = await db.updateSource(newSource.id, {
      status: 'synced',
      lastCrawl: new Date().toISOString(),
      chunksCount: chunks.length,
      errorMessage: null
    });

    await db.addLog(`Archivo "${filename}" procesado con éxito. Extranjeros ${chunks.length} fragmentos.`, 'success');

    res.status(201).json({ success: true, source: updatedSource });
  } catch (err) {
    console.error('File ingest error:', err);
    await db.addLog(`Error al procesar archivo ${filename}: ${err.message}`, 'error');
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/sources/:id - Delete a source and all its related content
app.delete('/api/sources/:id', async (req, res) => {
  const { id } = req.params;
  
  try {
    const source = await db.getSource(id);
    if (!source) {
      return res.status(404).json({ success: false, error: 'La fuente no existe.' });
    }

    // If it's a file, delete the file from physical disk too
    if (source.type === 'file' && source.filePath && fs.existsSync(source.filePath)) {
      try {
        fs.unlinkSync(source.filePath);
      } catch (err) {
        console.error('Failed to delete physical file:', err);
      }
    }

    await db.deleteSource(id);
    await db.addLog(`Fuente eliminada con éxito: ${source.title || source.url}`, 'info');
    res.json({ success: true, message: 'Fuente eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/sources/:id/sync - Manually trigger sync/crawl
app.post('/api/sources/:id/sync', async (req, res) => {
  const { id } = req.params;

  try {
    const source = await db.getSource(id);
    if (!source) {
      return res.status(404).json({ success: false, error: 'La fuente no existe.' });
    }

    if (source.type === 'file') {
      return res.status(400).json({ success: false, error: 'Los archivos no soportan re-rastreo web.' });
    }

    await db.addLog(`Sincronización manual iniciada para: ${source.url}`, 'info');
    
    // Run async background update
    syncSource(source).catch(err => {
      console.error('Manual sync async error:', err);
    });

    res.json({ success: true, message: 'Sincronización en segundo plano iniciada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/sources/:id/embed - Manually trigger embedding generation for all chunks of a source
app.post('/api/sources/:id/embed', async (req, res) => {
  const { id } = req.params;

  try {
    const source = await db.getSource(id);
    if (!source) {
      return res.status(404).json({ success: false, error: 'La fuente no existe.' });
    }

    const chunks = await db.getChunksBySource(id);
    if (chunks.length === 0) {
      return res.status(400).json({ success: false, error: 'Esta fuente no tiene fragmentos indexados. Sincronízala primero.' });
    }

    await db.addLog(`Re-generación de embeddings iniciada para: ${source.title || source.url} (${chunks.length} fragmentos)`, 'info');

    // Run embedding in background — don't block HTTP response
    embedAndStoreChunks(id, chunks).catch(err => {
      console.error('Manual embed async error:', err);
    });

    res.json({ success: true, message: `Generación de ${chunks.length} embeddings iniciada en segundo plano.` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/chat - Query the chatbot
app.post('/api/chat', async (req, res) => {
  const { question } = req.body;
  
  if (!question) {
    return res.status(400).json({ success: false, error: 'La pregunta es requerida.' });
  }

  try {
    const response = await generateChatResponse(question);
    res.json({ success: true, data: response });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/logs - Get crawling logs
app.get('/api/logs', async (req, res) => {
  try {
    const logs = await db.getLogs();
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/logs/clear - Clear logs
app.post('/api/logs/clear', async (req, res) => {
  try {
    await db.clearLogs();
    res.json({ success: true, message: 'Logs limpiados.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ----------------------------------------------------
// ADMINISTRATOR AUTHENTICATION
// ----------------------------------------------------

const adminSessions = new Set();

// Middleware to secure administrator endpoints
export function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: 'Acceso denegado. Se requiere autenticación de administrador.' });
  }

  const token = authHeader.split(' ')[1];
  if (!adminSessions.has(token)) {
    return res.status(403).json({ success: false, error: 'Sesión inválida o expirada. Por favor, inicia sesión de nuevo.' });
  }

  next();
}

// POST /api/auth/login - Admin Authentication login
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  const expectedUsername = process.env.ADMIN_USERNAME || 'admin';
  const expectedPassword = process.env.ADMIN_PASSWORD || 'admincatamarca';

  if (username === expectedUsername && password === expectedPassword) {
    const token = crypto.randomUUID();
    adminSessions.add(token);
    res.json({ success: true, token });
  } else {
    res.status(401).json({ success: false, error: 'Usuario o contraseña incorrectos.' });
  }
});

// POST /api/auth/logout - Admin session termination
app.post('/api/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    adminSessions.delete(token);
  }
  res.json({ success: true, message: 'Sesión cerrada correctamente.' });
});

// GET /api/settings - Get settings configuration
app.get('/api/settings', async (req, res) => {
  try {
    const settings = await db.getSettings();
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/settings - Save settings and update the scheduler (Protected by requireAdmin)
app.post('/api/settings', requireAdmin, async (req, res) => {
  const { syncIntervalMinutes, geminiModel, temperature, geminiApiKey, schedulerEnabled, botName } = req.body;

  try {
    const updated = await db.saveSettings({
      syncIntervalMinutes: parseFloat(syncIntervalMinutes || 60),
      geminiModel: geminiModel || 'gemini-1.5-flash',
      temperature: parseFloat(temperature || 0.2),
      schedulerEnabled: schedulerEnabled !== undefined ? String(schedulerEnabled) : 'true',
      botName: botName || 'Cape-Bot'
    });

    // If API Key is provided in UI, we can update it in the process memory and .env file
    if (geminiApiKey !== undefined) {
      process.env.GEMINI_API_KEY = geminiApiKey;
      
      // Update .env file physically
      const envPath = path.join(__dirname, '..', '.env');
      if (fs.existsSync(envPath)) {
        let envContent = fs.readFileSync(envPath, 'utf-8');
        
        if (envContent.includes('GEMINI_API_KEY=')) {
          envContent = envContent.replace(/GEMINI_API_KEY=.*/, `GEMINI_API_KEY=${geminiApiKey}`);
        } else {
          envContent += `\nGEMINI_API_KEY=${geminiApiKey}`;
        }
        fs.writeFileSync(envPath, envContent, 'utf-8');
      }
    }

    await db.addLog('Configuraciones generales del sistema actualizadas.', 'info');
    
    // Reboot the sync scheduler with the new configuration interval
    await startScheduler();

    res.json({ success: true, settings: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ----------------------------------------------------
// EMBEDDABLE WIDGET SERVICE
// ----------------------------------------------------

// GET /widget/chat-widget.js - Serve the widget injector javascript file
app.get('/widget/chat-widget.js', (req, res) => {
  const widgetJsPath = path.join(__dirname, 'widget', 'chat-widget.js');
  if (fs.existsSync(widgetJsPath)) {
    res.setHeader('Content-Type', 'application/javascript');
    res.sendFile(widgetJsPath);
  } else {
    res.status(404).send('Widget script not found.');
  }
});

// GET /widget/chat-widget.css - Serve the widget stylesheet
app.get('/widget/chat-widget.css', (req, res) => {
  const widgetCssPath = path.join(__dirname, 'widget', 'chat-widget.css');
  if (fs.existsSync(widgetCssPath)) {
    res.setHeader('Content-Type', 'text/css');
    res.sendFile(widgetCssPath);
  } else {
    res.status(404).send('Widget stylesheet not found.');
  }
});

// GET /widget/demo - Serve the interactive demo page for widget testing
app.get('/widget/demo', (req, res) => {
  const demoPath = path.join(__dirname, 'widget', 'demo.html');
  if (fs.existsSync(demoPath)) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.sendFile(demoPath);
  } else {
    res.status(404).send('Demo page not found.');
  }
});

// ----------------------------------------------------
// FRONTEND STATIC HOSTING (PRODUCTION)
// ----------------------------------------------------

const frontendDistPath = path.join(__dirname, '..', 'frontend', 'dist');
if (fs.existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath));
  app.get('*', (req, res, next) => {
    // Pass API and Widget routes to other routers
    if (req.path.startsWith('/api/') || req.path.startsWith('/widget/')) {
      return next();
    }
    res.sendFile(path.join(frontendDistPath, 'index.html'));
  });
}

// ----------------------------------------------------
// STARTUP SERVER
// ----------------------------------------------------

app.listen(PORT, async () => {
  console.log(`====================================================`);
  console.log(`🚀 Cape-Bot v2 Server running on http://localhost:${PORT}`);
  console.log(`🗄️  Database: PostgreSQL (${process.env.PG_HOST || 'localhost'}:${process.env.PG_PORT || '5432'}/${process.env.PG_DATABASE || 'cape_bot'})`);
  console.log(`====================================================`);
  
  // Start the sync check schedule
  await startScheduler();
});
