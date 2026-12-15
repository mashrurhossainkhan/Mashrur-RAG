require('dotenv').config();

const fs = require('fs');
const { GoogleGenAI } = require('@google/genai');

const keys = [1, 2, 3, 4, 5, 6]
  .map((number) => ({
    number,
    apiKey: process.env[`GEMINI_API_KEY_${number}`]?.trim(),
  }))
  .filter(({ apiKey }) => apiKey);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  if (!keys.length) {
    throw new Error('Set GEMINI_API_KEY_1 through GEMINI_API_KEY_5 in .env');
  }

  let keyIndex = 0;
  let ai = new GoogleGenAI({ apiKey: keys[keyIndex].apiKey });
  const chunks = JSON.parse(fs.readFileSync('chunks.json', 'utf8'));

  const outputFile = 'embeddings.json';

  const results = fs.existsSync(outputFile)
    ? JSON.parse(fs.readFileSync(outputFile, 'utf8'))
    : [];

  for (let i = results.length; i < chunks.length; i++) {
    const chunk = chunks[i];

    if (!chunk.content.trim()) {
      throw new Error(`Empty chunk at index ${i}`);
    }

    while (true) {
      try {
        const response = await ai.models.embedContent({
          model: 'gemini-embedding-001',
          contents: chunk.content,
          config: {
            taskType: 'RETRIEVAL_DOCUMENT',
            outputDimensionality: 768,
          },
        });

        results.push({
          source: chunk.source,
          content: chunk.content,
          embedding: response.embeddings[0].values,
        });

        fs.writeFileSync(outputFile, JSON.stringify(results, null, 2));

        console.log(`Completed ${i + 1}/${chunks.length}`);
        break;
      } catch (error) {
        if (error.status !== 429) throw error;
        if (keyIndex + 1 >= keys.length) {
          throw new Error(
            'All configured Gemini keys are rate limited. Run again later to resume.',
          );
        }

        keyIndex++;
        const { number, apiKey } = keys[keyIndex];
        console.log(
          `Rate limited. Retrying chunk ${i + 1} with GEMINI_API_KEY_${number}`,
        );
        ai = new GoogleGenAI({ apiKey });
      }
    }

    await sleep(2000);
  }

  console.log('Embedding generation completed!');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
