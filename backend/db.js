import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const { Pool } = pg;

// PostgreSQL connection pool
const pool = new Pool({
  host: process.env.PG_HOST || 'localhost',
  port: parseInt(process.env.PG_PORT || '5432'),
  database: process.env.PG_DATABASE || 'cape_bot',
  user: process.env.PG_USER || 'postgres',
  password: process.env.PG_PASSWORD || '',
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle PG client', err);
});

// ─────────────────────────────────────────────────
// SCHEMA INITIALIZATION
// ─────────────────────────────────────────────────

export async function initDb() {
  const client = await pool.connect();
  try {
    // Enable pgvector extension (requires the extension to be installed on the server)
    await client.query(`CREATE EXTENSION IF NOT EXISTS vector;`);

    // Sources table
    await client.query(`
      CREATE TABLE IF NOT EXISTS sources (
        id          TEXT PRIMARY KEY,
        created_at  TIMESTAMPTZ DEFAULT NOW(),
        updated_at  TIMESTAMPTZ,
        last_crawl  TIMESTAMPTZ,
        status      TEXT DEFAULT 'pending',
        chunks_count INTEGER DEFAULT 0,
        hash        TEXT DEFAULT '',
        error_message TEXT,
        type        TEXT,
        title       TEXT,
        url         TEXT,
        file_path   TEXT,
        max_depth   INTEGER DEFAULT 1
      );
    `);

    // Chunks table with vector column (1536 dims = text-embedding-3-small)
    await client.query(`
      CREATE TABLE IF NOT EXISTS chunks (
        id         TEXT PRIMARY KEY,
        source_id  TEXT REFERENCES sources(id) ON DELETE CASCADE,
        text       TEXT,
        metadata   JSONB DEFAULT '{}',
        embedding  vector(1536),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // IVFFlat index for fast approximate cosine similarity search
    await client.query(`
      CREATE INDEX IF NOT EXISTS chunks_embedding_idx
        ON chunks USING ivfflat (embedding vector_cosine_ops)
        WITH (lists = 50);
    `);

    // Logs table
    await client.query(`
      CREATE TABLE IF NOT EXISTS logs (
        id        TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        timestamp TIMESTAMPTZ DEFAULT NOW(),
        message   TEXT,
        type      TEXT DEFAULT 'info'
      );
    `);

    // Settings table (key-value pairs)
    await client.query(`
      CREATE TABLE IF NOT EXISTS settings (
        key   TEXT PRIMARY KEY,
        value TEXT
      );
    `);

    // Seed default settings if not already set
    const defaultSettings = {
      syncIntervalMinutes: '60',
      chatModel: process.env.CHAT_MODEL || 'minimax/minimax-m2.5',
      embeddingModel: process.env.EMBEDDING_MODEL || 'openai/text-embedding-3-small',
      temperature: '0.2',
      schedulerEnabled: 'true',
      botName: 'Cape-Bot',
    };

    for (const [key, value] of Object.entries(defaultSettings)) {
      await client.query(
        `INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING;`,
        [key, value]
      );
    }
    // Seed initial log
    await client.query(`
      INSERT INTO logs (id, message, type)
      VALUES ('seed-init', 'Base de datos PostgreSQL + pgvector inicializada con éxito.', 'success')
      ON CONFLICT (id) DO NOTHING;
    `);

    console.log('✅ PostgreSQL schema initialized successfully.');
  } catch (err) {
    console.error('❌ Error initializing database schema:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

// ─────────────────────────────────────────────────
// DB API
// ─────────────────────────────────────────────────

export const db = {

  // ── Sources ──────────────────────────────────────

  async getSources() {
    const { rows } = await pool.query(`SELECT * FROM sources ORDER BY created_at DESC`);
    return rows.map(toSource);
  },

  async getSource(id) {
    const { rows } = await pool.query(`SELECT * FROM sources WHERE id = $1`, [id]);
    return rows[0] ? toSource(rows[0]) : null;
  },

  async addSource(source) {
    const id = source.id || crypto.randomUUID();
    const { rows } = await pool.query(
      `INSERT INTO sources
        (id, type, title, url, file_path, max_depth, status, hash, chunks_count, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        id,
        source.type || 'web',
        source.title || '',
        source.url || null,
        source.filePath || source.file_path || null,
        source.maxDepth || source.max_depth || 1,
        source.status || 'pending',
        source.hash || '',
        source.chunksCount || 0,
        source.errorMessage || null,
      ]
    );
    return toSource(rows[0]);
  },

  async updateSource(id, updates) {
    const fields = [];
    const values = [];
    let idx = 1;

    const map = {
      status: 'status',
      title: 'title',
      hash: 'hash',
      chunksCount: 'chunks_count',
      errorMessage: 'error_message',
      lastCrawl: 'last_crawl',
    };

    for (const [jsKey, pgCol] of Object.entries(map)) {
      if (updates[jsKey] !== undefined) {
        fields.push(`${pgCol} = $${idx++}`);
        values.push(updates[jsKey]);
      }
    }

    if (fields.length === 0) return this.getSource(id);

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const { rows } = await pool.query(
      `UPDATE sources SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
      values
    );
    return rows[0] ? toSource(rows[0]) : null;
  },

  async deleteSource(id) {
    // Chunks are deleted via CASCADE
    await pool.query(`DELETE FROM sources WHERE id = $1`, [id]);
    return true;
  },

  // ── Chunks ──────────────────────────────────────

  async getChunks() {
    const { rows } = await pool.query(`SELECT id, source_id, text, metadata, created_at FROM chunks ORDER BY created_at`);
    return rows.map(toChunk);
  },

  async getChunksBySource(sourceId) {
    const { rows } = await pool.query(
      `SELECT id, source_id, text, metadata, created_at FROM chunks WHERE source_id = $1`,
      [sourceId]
    );
    return rows.map(toChunk);
  },

  async saveChunks(sourceId, newChunks) {
    // Delete old chunks for this source first
    await pool.query(`DELETE FROM chunks WHERE source_id = $1`, [sourceId]);

    const saved = [];
    for (let i = 0; i < newChunks.length; i++) {
      const chunk = newChunks[i];
      const id = `${sourceId}-c${i}`;
      const { rows } = await pool.query(
        `INSERT INTO chunks (id, source_id, text, metadata)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET text = EXCLUDED.text, metadata = EXCLUDED.metadata
         RETURNING id, source_id, text, metadata, created_at`,
        [id, sourceId, chunk.text, JSON.stringify(chunk.metadata || {})]
      );
      saved.push(toChunk(rows[0]));
    }

    // Update chunks_count on the source
    await pool.query(
      `UPDATE sources SET chunks_count = $1, updated_at = NOW() WHERE id = $2`,
      [saved.length, sourceId]
    );

    return saved;
  },

  async saveChunkEmbedding(chunkId, vector) {
    // vector is a float[] of length 1536
    const vectorStr = `[${vector.join(',')}]`;
    await pool.query(
      `UPDATE chunks SET embedding = $1::vector WHERE id = $2`,
      [vectorStr, chunkId]
    );
  },

  async deleteChunksBySource(sourceId) {
    await pool.query(`DELETE FROM chunks WHERE source_id = $1`, [sourceId]);
    await pool.query(
      `UPDATE sources SET chunks_count = 0, updated_at = NOW() WHERE id = $1`,
      [sourceId]
    );
  },

  /**
   * Vector similarity search using cosine distance.
   * Returns topK chunks ordered by similarity (most similar first).
   * Falls back gracefully if no embeddings exist yet.
   */
  async searchByVector(queryVector, topK = 4) {
    const vectorStr = `[${queryVector.join(',')}]`;
    const { rows } = await pool.query(
      `SELECT
         c.id, c.source_id, c.text, c.metadata, c.created_at,
         s.title AS source_title,
         COALESCE(s.url, s.file_path, '') AS source_url,
         1 - (c.embedding <=> $1::vector) AS similarity
       FROM chunks c
       LEFT JOIN sources s ON c.source_id = s.id
       WHERE c.embedding IS NOT NULL
       ORDER BY c.embedding <=> $1::vector
       LIMIT $2`,
      [vectorStr, topK]
    );
    return rows.map(r => ({
      ...toChunk(r),
      sourceTitle: r.source_title || 'Desconocida',
      sourceUrl: r.source_url || '',
      score: parseFloat(r.similarity) || 0,
      matches: [],
    }));
  },

  // ── Logs ──────────────────────────────────────────

  async getLogs() {
    const { rows } = await pool.query(`SELECT * FROM logs ORDER BY timestamp DESC LIMIT 200`);
    return rows.map(r => ({
      id: r.id,
      timestamp: r.timestamp,
      message: r.message,
      type: r.type,
    }));
  },

  async addLog(message, type = 'info') {
    const id = crypto.randomUUID();
    const { rows } = await pool.query(
      `INSERT INTO logs (id, message, type) VALUES ($1, $2, $3) RETURNING *`,
      [id, message, type]
    );
    // Cap logs to 200
    await pool.query(`
      DELETE FROM logs WHERE id NOT IN (
        SELECT id FROM logs ORDER BY timestamp DESC LIMIT 200
      )
    `);
    return rows[0];
  },

  async clearLogs() {
    await pool.query(`DELETE FROM logs`);
  },

  // ── Settings ──────────────────────────────────────

  async getSettings() {
    const { rows } = await pool.query(`SELECT key, value FROM settings`);
    const raw = Object.fromEntries(rows.map(r => [r.key, r.value]));
    return {
      syncIntervalMinutes: parseFloat(raw.syncIntervalMinutes || '60'),
      chatModel: raw.chatModel || (process.env.CHAT_MODEL || 'minimax/minimax-m2.5'),
      embeddingModel: raw.embeddingModel || (process.env.EMBEDDING_MODEL || 'openai/text-embedding-3-small'),
      temperature: parseFloat(raw.temperature || '0.2'),
      schedulerEnabled: raw.schedulerEnabled !== 'false',
      botName: raw.botName || 'Cape-Bot',
    };
  },

  async saveSettings(newSettings) {
    for (const [key, value] of Object.entries(newSettings)) {
      await pool.query(
        `INSERT INTO settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [key, String(value)]
      );
    }
    return this.getSettings();
  },
};

// ─────────────────────────────────────────────────
// Row mappers (snake_case → camelCase)
// ─────────────────────────────────────────────────

function toSource(r) {
  return {
    id: r.id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastCrawl: r.last_crawl,
    status: r.status,
    chunksCount: r.chunks_count,
    hash: r.hash,
    errorMessage: r.error_message,
    type: r.type,
    title: r.title,
    url: r.url,
    filePath: r.file_path,
    maxDepth: r.max_depth,
  };
}

function toChunk(r) {
  return {
    id: r.id,
    sourceId: r.source_id,
    text: r.text,
    metadata: typeof r.metadata === 'string' ? JSON.parse(r.metadata) : (r.metadata || {}),
    createdAt: r.created_at,
  };
}
