import { db } from './db.js';
import { embedText } from './embedder.js';

const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1';

// Common stop words (Spanish + English) for keyword fallback
const STOP_WORDS = new Set([
  'de', 'la', 'que', 'el', 'en', 'y', 'a', 'los', 'del', 'se', 'las', 'por', 'un', 'para', 'con', 'no', 'una',
  'su', 'al', 'lo', 'como', 'más', 'pero', 'sus', 'este', 'o', 'esta', 'entre', 'cuando', 'muy', 'sin',
  'sobre', 'también', 'me', 'nos', 'le', 'te', 'ya', 'son', 'mi', 'tengo', 'hay', 'donde', 'quien',
  'cual', 'cuales', 'estos', 'estas',
  'the', 'a', 'an', 'and', 'but', 'or', 'for', 'nor', 'on', 'at', 'to', 'from', 'by', 'with', 'about',
  'in', 'out', 'is', 'are', 'was', 'be', 'been', 'has', 'have', 'had', 'do', 'does', 'did'
]);

function extractKeywords(prompt) {
  if (!prompt || typeof prompt !== 'string') return [];
  return prompt
    .toLowerCase()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?"']/g, ' ')
    .split(/\s+/)
    .map(w => w.trim())
    .filter(w => w.length > 2 && !STOP_WORDS.has(w));
}

/**
 * Keyword fallback search — used when no embeddings are available yet.
 * TF-IDF style scoring over all chunks in the DB.
 */
async function keywordSearch(queryText, topK = 4) {
  const keywords = extractKeywords(queryText);
  if (keywords.length === 0) return [];

  const chunks = await db.getChunks();
  const sources = await db.getSources();
  const scoredChunks = [];

  for (const chunk of chunks) {
    const source = sources.find(s => s.id === chunk.sourceId);
    const sourceTitle = source ? source.title.toLowerCase() : '';
    const sourceUrl = source ? (source.url || '').toLowerCase() : '';
    const textLower = chunk.text.toLowerCase();

    let score = 0;
    const matches = [];

    for (const kw of keywords) {
      let termCount = 0;
      let pos = textLower.indexOf(kw);
      while (pos !== -1) { termCount++; pos = textLower.indexOf(kw, pos + 1); }
      if (termCount > 0) { score += termCount * 1.0; matches.push(kw); }
      if (sourceTitle.includes(kw)) score += 5.0;
      if (sourceUrl.includes(kw)) score += 3.0;
    }

    if (score > 0) {
      scoredChunks.push({
        ...chunk,
        sourceTitle: source ? source.title : 'Archivo',
        sourceUrl: source ? (source.url || source.filePath || '') : '',
        score,
        matches,
      });
    }
  }

  return scoredChunks.sort((a, b) => b.score - a.score).slice(0, topK);
}

/**
 * Vector similarity search via pgvector.
 * Falls back to keyword search if embeddings are not available.
 */
export async function searchKnowledgeBase(queryText, topK = 4) {
  const apiKey = process.env.OPENROUTER_API_KEY;

  if (apiKey) {
    try {
      const queryVector = await embedText(queryText);
      const results = await db.searchByVector(queryVector, topK);
      if (results.length > 0) return results;
      // No vector results means chunks haven't been embedded yet → fall through
    } catch (err) {
      console.warn('Vector search failed, falling back to keyword search:', err.message);
    }
  }

  // Keyword fallback (no API key or no embeddings stored yet)
  return keywordSearch(queryText, topK);
}

/**
 * Generates a grounded AI response via OpenRouter (MiniMax M2.5 by default).
 * Returns the answer, sources, real token usage, and the method used.
 */
export async function generateChatResponse(userQuestion) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const settings = await db.getSettings();
  const botName = settings.botName || 'Cape-Bot';

  // 1. Retrieve relevant chunks
  const matchedChunks = await searchKnowledgeBase(userQuestion, 4);

  // Build deduplicated source citation list
  const uniqueSources = [];
  const seenUrls = new Set();
  for (const c of matchedChunks) {
    const url = c.sourceUrl || '';
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      uniqueSources.push({ id: c.sourceId, title: c.sourceTitle, url });
    }
  }

  // 2. Guard: no data indexed at all
  const dbSourcesCount = (await db.getSources()).length;
  if (dbSourcesCount === 0) {
    return {
      answer: `¡Hola! Soy ${botName}, tu asistente virtual. Estoy aquí para ayudarte y responder tus preguntas sobre la información oficial de nuestro sistema. ¿En qué te puedo colaborar hoy?`,
      sources: [],
      tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      method: 'no_data',
    };
  }

  // 3. No API key → local keyword response only
  if (!apiKey) {
    if (matchedChunks.length === 0) {
      return {
        answer: `¡Hola! Soy ${botName}. Actualmente no dispongo de información oficial sobre esa consulta en mis registros.`,
        sources: [],
        tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        method: 'local_fallback_no_match',
      };
    }

    let responseText = `¡Hola! Estoy en **Modo Local (Búsqueda por Palabras Clave)** porque no se ha configurado una clave API de OpenRouter.\n\nHe encontrado las siguientes secciones relevantes para tu consulta:\n\n`;
    matchedChunks.forEach((chunk, i) => {
      responseText += `**[${i + 1}] Del sitio/archivo "${chunk.sourceTitle}":**\n> "...${chunk.text}..."\n\n`;
    });
    responseText += `*Para habilitar respuestas inteligentes con IA, agrega tu \`OPENROUTER_API_KEY\` en el archivo \`.env\`.*`;

    return {
      answer: responseText,
      sources: uniqueSources,
      tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      method: 'local_search_only',
    };
  }

  // 4. AI Mode via OpenRouter
  try {
    const chatModel = settings.chatModel || 'minimax/minimax-m2.5';

    // Build context string
    let contextText = '';
    if (matchedChunks.length === 0) {
      contextText = '[NO SE ENCONTRARON COINCIDENCIAS EN LA BASE DE DATOS]';
    } else {
      matchedChunks.forEach((chunk, i) => {
        contextText += `[FRAGMENTO ${i + 1}]\nFUENTE: ${chunk.sourceTitle} (${chunk.sourceUrl})\nCONTENIDO: ${chunk.text}\n----------------------------------------\n`;
      });
    }

    const systemPrompt = `Eres ${botName}, un asistente virtual sumamente amigable, servicial, cálido y profesional.
Tu única función es responder preguntas del usuario basándote estrictamente en los fragmentos de información (Contexto) que se te proporcionan.

REGLAS CRÍTICAS:
1. Sé extremadamente amigable y servicial.
2. Habla ÚNICAMENTE sobre los temas de la información cargada en el Contexto.
3. Si la respuesta NO se encuentra en el Contexto proporcionado, explica amigablemente que actualmente no dispones de registros sobre ese tema específico en tu sistema, y que estás diseñado para responder consultas sobre la información oficial. Sugiere amablemente consultar sobre otra temática.
4. NUNCA menciones que la base de datos está vacía, ni que no hay información cargada. NUNCA hables de "el administrador" o de "subir/cargar archivos o documentos". NUNCA le pidas ni sugieras al usuario final que cargue ningún contenido (los datos se gestionan de forma interna).
5. NUNCA inventes información. Si no está en el contexto, indícalo de manera sumamente atenta y educada.
6. Cita las fuentes cuando des respuestas (mencionando el título del sitio o archivo).
7. Mantén respuestas claras y estructuradas usando viñetas si es necesario.`;

    const userPrompt = `CONTESTA LA PREGUNTA USANDO EL SIGUIENTE CONTEXTO:
=== CONTEXTO ===
${contextText}
================

PREGUNTA: "${userQuestion}"

RECUERDA: Si la información no está en el contexto, niégate amigablemente y recuerda que solo respondes sobre los temas de los archivos o páginas cargadas.`;

    const response = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'http://localhost:3001',
        'X-Title': 'Cape-Bot v2',
      },
      body: JSON.stringify({
        model: chatModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: settings.temperature || 0.2,
        max_tokens: 1000,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`OpenRouter Chat API error ${response.status}: ${errText}`);
    }

    const data = await response.json();
    const answerText = data.choices?.[0]?.message?.content || 'No se pudo obtener respuesta.';
    const usage = data.usage || {};

    return {
      answer: answerText,
      sources: uniqueSources,
      tokenUsage: {
        promptTokens: usage.prompt_tokens || 0,
        completionTokens: usage.completion_tokens || 0,
        totalTokens: usage.total_tokens || 0,
      },
      method: 'openrouter_ai',
      model: chatModel,
    };

  } catch (err) {
    console.error('Error generating AI response via OpenRouter:', err);
    await db.addLog(`Error en consulta OpenRouter AI: ${err.message}`, 'error');

    // Fallback: return local search results on API failure
    return {
      answer: `¡Hola! Hubo un inconveniente al conectar con el servidor de Inteligencia Artificial.\n\n*Error: ${err.message}*\n\nSin embargo, aquí tienes los fragmentos relevantes de mi base de datos local:\n\n` +
        matchedChunks.map((c, i) => `**[${i + 1}] "${c.sourceTitle}":**\n> "...${c.text}..."`).join('\n\n') +
        `\n\n*Por favor, verifica tu \`OPENROUTER_API_KEY\` en el archivo \`.env\`.*`,
      sources: uniqueSources,
      tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      method: 'openrouter_error_fallback',
    };
  }
}
