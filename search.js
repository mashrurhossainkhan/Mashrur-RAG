const path = require('node:path');
const { GoogleGenAI } = require('@google/genai');
const { Client } = require('pg');
const pgvector = require('pgvector');

require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

async function withGemini(operation, request) {
  const keys = [1, 2, 3, 4, 5, 6]
    .map(number => process.env[`GEMINI_API_KEY_${number}`]?.trim())
    .filter(Boolean);
  if (!keys.length) throw new Error('Set at least one of GEMINI_API_KEY_1 through GEMINI_API_KEY_6 in .env.');
  for (const apiKey of keys) {
    const ai = new GoogleGenAI({ apiKey });
    try {
      return await request(ai);
    } catch (error) {
      if (error.status === 429) continue;
      throw new Error(`Gemini ${operation} failed (${error.status || 'connection error'}).`);
    }
  }
  throw new Error('All configured Gemini keys are rate limited. Try again later.');
}

async function embedQuestion(question) {
  const response = await withGemini('embedding', ai => ai.models.embedContent({
    model: 'gemini-embedding-001',
    contents: question,
    config: { taskType: 'RETRIEVAL_QUERY', outputDimensionality: 768 },
  }));

  const vector = response?.embeddings?.[0]?.values;
  if (!Array.isArray(vector) || vector.length !== 768 ||
      !vector.every(Number.isFinite) || !vector.some(value => value !== 0)) {
    throw new Error('Expected a nonzero Gemini embedding with 768 finite values.');
  }
  return vector;
}

function isIntroduction(question) {
  const text = question.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  const person = '(?:yourself|mashrur(?: hossain khan)?|the candidate)';
  return new RegExp(
    '^(?:(?:can|could|would) you |please )*(?:' +
    'tell (?:me|us) (?:a (?:little |little bit |bit )?)?(?:more )?about ' + person +
    '|(?:briefly )?introduce ' + person +
    '|who (?:are you|is mashrur(?: hossain khan)?)' +
    '|(?:walk (?:me|us) through|summarize) your (?:resume|cv|background)' +
    ')(?: please| briefly| in brief)?$',
  ).test(text);
}

async function retrieveChunks(question) {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('Set DATABASE_URL in .env.');

  const introduction = isIntroduction(question);
  const query = introduction
    ? 'Mashrur Hossain Khan professional summary, work experience, technical skills and education'
    : question;
  const embedding = await embedQuestion(query);
  const db = new Client({ connectionString });
  try {
    await db.connect();
    const { rows } = await db.query(
      introduction
        ? `SELECT source, content, distance FROM (
             SELECT DISTINCT ON (content) source, content, embedding <=> $1::vector AS distance
             FROM documents WHERE source LIKE 'CV-%'
             ORDER BY content, distance, source
           ) AS cv
           ORDER BY distance, source
           LIMIT 3`
        : `SELECT source, content, embedding <=> $1::vector AS distance
       FROM documents
       ORDER BY embedding <=> $1::vector
       LIMIT 3`,
      [pgvector.toSql(embedding)],
    );

    return rows;
  } finally {
    await db.end();
  }
}

async function main() {
  const question = process.argv.slice(2).join(' ').trim();
  if (!question) throw new Error('Usage: node search.js "Your question"');

  const rows = await retrieveChunks(question);
  if (!rows.length) {
    console.log('No documents found in Neon. Upload your embeddings first.');
    return;
  }
  rows.forEach((row, index) => {
    console.log(`\nResult ${index + 1}`);
    console.log(`Source: ${row.source}`);
    console.log(`Distance: ${Number(row.distance).toFixed(4)}`);
    console.log(`Content: ${row.content}`);
  });
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { retrieveChunks, withGemini, isIntroduction };
