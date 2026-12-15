const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const pgvector = require('pgvector');

require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, name), 'utf8'));
}

function validate(chunks, documents) {
  if (!Array.isArray(chunks) || !chunks.length || !Array.isArray(documents)) {
    throw new Error('Expected a nonempty chunk list and an embeddings array.');
  }
  if (documents.length !== chunks.length) {
    throw new Error(`Found ${documents.length} embeddings for ${chunks.length} chunks. Upload cancelled.`);
  }
  documents.forEach((doc, i) => {
    if (typeof doc?.source !== 'string' || !doc.source.trim() ||
        typeof doc.content !== 'string' || !doc.content.trim() ||
        doc.source !== chunks[i]?.source || doc.content !== chunks[i]?.content) {
      throw new Error(`Invalid or mismatched document at index ${i}.`);
    }
    if (!Array.isArray(doc.embedding) || doc.embedding.length !== 768 ||
        !doc.embedding.every(Number.isFinite)) {
      throw new Error(`Expected 768 finite embedding values at index ${i}.`);
    }
  });
}

async function upload(db, documents) {
  try {
    await db.connect();
    await db.query('BEGIN');
    try {
      const schema = await db.query(`
        SELECT attname, format_type(atttypid, atttypmod) AS type
        FROM pg_attribute
        WHERE attrelid = 'documents'::regclass AND NOT attisdropped
          AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')
      `);
      const columns = new Map(schema.rows.map(row => [row.attname, row.type]));
      if (!columns.has('source') || !columns.has('content') ||
          columns.get('embedding') !== 'vector(768)') {
        throw new Error('Check the vector extension and documents columns (source, content, embedding vector(768)).');
      }

      await db.query('TRUNCATE TABLE documents');
      for (let i = 0; i < documents.length; i++) {
        const doc = documents[i];
        await db.query(
          'INSERT INTO documents (source, content, embedding) VALUES ($1, $2, $3)',
          [doc.source, doc.content, pgvector.toSql(doc.embedding)],
        );
        if ((i + 1) % 100 === 0) console.log(`Inserted ${i + 1}/${documents.length}`);
      }
      const result = await db.query('SELECT count(*) AS total FROM documents');
      if (Number(result.rows[0].total) !== documents.length) {
        throw new Error('Row count mismatch. Cancelling upload.');
      }
      await db.query('COMMIT');
      console.log(`Uploaded ${documents.length} embeddings!`);
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  } finally {
    await db.end();
  }
}

async function main() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('Set DATABASE_URL in .env.');
  const documents = readJson('embeddings.json');
  validate(readJson('chunks.json'), documents);
  await upload(new Client({ connectionString }), documents);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { validate, upload };
