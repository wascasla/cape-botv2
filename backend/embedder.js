import { db } from './db.js';

const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1';
const EMBEDDING_BATCH_SIZE = 20; // Max texts per API call

/**
 * Generates an embedding vector for a single text string via OpenRouter.
 * @param {string} text
 * @param {string} model - Embedding model ID (default: openai/text-embedding-3-small)
 * @returns {Promise<number[]>} Float array of 1536 dimensions
 */
export async function embedText(text, model = null) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error('OPENROUTER_API_KEY not configured.');

  const settings = await db.getSettings();
  const embeddingModel = model || settings.embeddingModel || 'openai/text-embedding-3-small';

  const response = await fetch(`${OPENROUTER_API_BASE}/embeddings`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost:3001',
      'X-Title': 'Cape-Bot v2',
    },
    body: JSON.stringify({
      model: embeddingModel,
      input: text,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`OpenRouter Embeddings API error ${response.status}: ${errText}`);
  }

  const data = await response.json();
  if (!data.data || !data.data[0] || !data.data[0].embedding) {
    throw new Error('Invalid embeddings response from OpenRouter.');
  }

  return data.data[0].embedding;
}

/**
 * Generates embeddings for all chunks of a source and stores them in PostgreSQL.
 * Processes in batches to avoid rate limits.
 * @param {string} sourceId
 * @param {Array<{id: string, text: string}>} chunks
 */
export async function embedAndStoreChunks(sourceId, chunks) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.warn('⚠️  OPENROUTER_API_KEY not set — skipping embedding generation.');
    await db.addLog(
      `Embeddings no generados para fuente ${sourceId}: OPENROUTER_API_KEY no configurada. La búsqueda semántica usará modo keyword.`,
      'warn'
    );
    return;
  }

  const settings = await db.getSettings();
  const embeddingModel = settings.embeddingModel || 'openai/text-embedding-3-small';

  console.log(`🔢 Generando embeddings para ${chunks.length} fragmentos (modelo: ${embeddingModel})...`);
  await db.addLog(`Generando embeddings para ${chunks.length} fragmentos de la fuente ${sourceId}...`, 'info');

  let embeddedCount = 0;
  let errorCount = 0;

  // Process in batches
  for (let i = 0; i < chunks.length; i += EMBEDDING_BATCH_SIZE) {
    const batch = chunks.slice(i, i + EMBEDDING_BATCH_SIZE);

    // Call embeddings API with array of texts (batch call)
    try {
      const response = await fetch(`${OPENROUTER_API_BASE}/embeddings`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'http://localhost:3001',
          'X-Title': 'Cape-Bot v2',
        },
        body: JSON.stringify({
          model: embeddingModel,
          input: batch.map(c => c.text),
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        console.error(`❌ Embedding batch error (${i}–${i + batch.length}): ${response.status} ${errText}`);
        errorCount += batch.length;
        continue;
      }

      const data = await response.json();
      if (!data.data) {
        errorCount += batch.length;
        continue;
      }

      // Store each embedding vector
      for (let j = 0; j < data.data.length; j++) {
        const embedding = data.data[j].embedding;
        const chunkId = batch[j].id;
        if (embedding && chunkId) {
          await db.saveChunkEmbedding(chunkId, embedding);
          embeddedCount++;
        }
      }

      // Small delay between batches to respect rate limits
      if (i + EMBEDDING_BATCH_SIZE < chunks.length) {
        await new Promise(r => setTimeout(r, 500));
      }
    } catch (err) {
      console.error(`❌ Embedding batch failed:`, err.message);
      errorCount += batch.length;
    }
  }

  const message = errorCount === 0
    ? `✅ Embeddings generados para ${embeddedCount}/${chunks.length} fragmentos de fuente ${sourceId}.`
    : `⚠️ Embeddings: ${embeddedCount} exitosos, ${errorCount} fallidos para fuente ${sourceId}.`;

  console.log(message);
  await db.addLog(message, errorCount === 0 ? 'success' : 'warn');
}
