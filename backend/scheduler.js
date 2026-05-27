import { db } from './db.js';
import { scrapeWebsite, computeHash } from './scraper.js';
import { chunkText } from './parser.js';
import { embedAndStoreChunks } from './embedder.js';

let schedulerIntervalId = null;
let isSyncingActive = false;

/**
 * Runs a sync cycle for a single web source.
 * Scrapes, hashes, detects changes, updates search database chunks.
 * @param {object} source - Database source object
 * @returns {Promise<boolean>} True if changes were detected and saved, false otherwise
 */
export async function syncSource(source) {
  if (!source || source.type !== 'web') return false;
  
  const sourceId = source.id;
  const startUrl = source.url;
  const maxDepth = source.maxDepth || 1;

  try {
    db.updateSource(sourceId, { status: 'indexing', errorMessage: null });
    
    // 1. Recursive scrape of the website domain pages
    const pages = await scrapeWebsite(startUrl, maxDepth, sourceId);
    
    if (pages.length === 0) {
      throw new Error('No se pudo extraer contenido de ninguna página.');
    }

    // 2. Combine and sort page content to generate a deterministic hash of the entire website scope
    const sortedPages = [...pages].sort((a, b) => a.url.localeCompare(b.url));
    const combinedCleanText = sortedPages.map(p => p.text).join('\n---\n');
    const newHash = computeHash(combinedCleanText);
    
    const isFirstTime = !source.hash;
    const isChanged = source.hash !== newHash;

    if (isFirstTime || isChanged) {
      // 3. Process new text segments / chunks
      const allChunks = [];
      
      for (const page of sortedPages) {
        const pageChunks = chunkText(page.text, {
          title: page.title,
          url: page.url,
          depth: page.depth
        });
        allChunks.push(...pageChunks);
      }

      // 4. Save chunks to Database
      const savedChunks = await db.saveChunks(sourceId, allChunks);
      db.updateSource(sourceId, {
        status: isFirstTime ? 'synced' : 'changed',
        lastCrawl: new Date().toISOString(),
        hash: newHash,
        chunksCount: allChunks.length,
        errorMessage: null
      });

      const logMsg = isFirstTime 
        ? `Indexación inicial exitosa de "${startUrl}". Extraídos ${allChunks.length} fragmentos en ${pages.length} páginas.`
        : `¡Cambios detectados en "${startUrl}"! Sincronización automática completada. Se actualizaron ${allChunks.length} fragmentos en ${pages.length} páginas.`;
      
      db.addLog(logMsg, 'success');

      // 5. Generate and store vector embeddings (runs async in background, non-blocking)
      embedAndStoreChunks(sourceId, savedChunks).catch(err => {
        console.error(`Embedding failed for source ${sourceId}:`, err.message);
        db.addLog(`Error al generar embeddings para "${startUrl}": ${err.message}`, 'warn');
      });

      return true;
    } else {
      // No changes detected
      db.updateSource(sourceId, {
        status: 'synced',
        lastCrawl: new Date().toISOString(),
        errorMessage: null
      });

      db.addLog(`Sincronización completada para "${startUrl}". No se detectaron cambios.`, 'info');
      return false;
    }

  } catch (err) {
    const errMsg = `Error al sincronizar "${startUrl}": ${err.message}`;
    console.error(errMsg);
    
    db.updateSource(sourceId, {
      status: 'failed',
      errorMessage: err.message
    });
    db.addLog(errMsg, 'error');
    return false;
  }
}

/**
 * Runs sync on all web sources in parallel or sequence
 */
export async function syncAllSources() {
  if (isSyncingActive) {
    db.addLog('Sincronización en curso omitida (ya hay una activa).', 'warn');
    return;
  }

  isSyncingActive = true;
  db.addLog('Iniciando ciclo programado de sincronización de fuentes...', 'info');

  try {
    const sources = db.getSources().filter(s => s.type === 'web');
    
    if (sources.length === 0) {
      db.addLog('Ciclo completado: No hay fuentes web cargadas.', 'info');
      isSyncingActive = false;
      return;
    }

    // Run sequentially to prevent rate limits or overloading local computer
    for (const source of sources) {
      await syncSource(source);
    }

    db.addLog('Ciclo programado de sincronización finalizado con éxito.', 'success');
  } catch (err) {
    db.addLog(`Ciclo de sincronización interrumpido por error: ${err.message}`, 'error');
  } finally {
    isSyncingActive = false;
  }
}

/**
 * Starts the background sync interval runner
 */
export async function startScheduler() {
  stopScheduler(); // safety reset

  const settings = await db.getSettings();
  if (settings.schedulerEnabled === false || settings.schedulerEnabled === 'false') {
    await db.addLog('El Planificador de sincronización automático está DESACTIVADO (Pausado).', 'warn');
    return;
  }

  const intervalMinutes = parseFloat(settings.syncIntervalMinutes || process.env.SYNC_INTERVAL_MINUTES || 60);
  const intervalMs = intervalMinutes * 60 * 1000;

  await db.addLog(`Planificador de sincronización iniciado. Frecuencia: cada ${intervalMinutes} minutos.`, 'info');

  schedulerIntervalId = setInterval(async () => {
    await syncAllSources();
  }, intervalMs);
}

/**
 * Stops the background scheduler
 */
export function stopScheduler() {
  if (schedulerIntervalId) {
    clearInterval(schedulerIntervalId);
    schedulerIntervalId = null;
    db.addLog('Planificador de sincronización detenido.', 'warn');
  }
}
