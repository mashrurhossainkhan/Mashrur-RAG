const fs = require('fs');

const chunkSize = 500;
const overlap = 100;
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

function splitOversizedSentence(sentence) {
  const parts = [];

  while (sentence.length > chunkSize) {
    const prefix = sentence.slice(0, chunkSize + 1);
    const lastSpace = prefix.lastIndexOf(' ');
    // If a single token exceeds the limit, keep surrogate pairs together.
    const hardLimit = /[\uD800-\uDBFF]$/.test(prefix.slice(0, chunkSize))
      ? chunkSize - 1
      : chunkSize;
    const end = lastSpace > 0 ? lastSpace : hardLimit;

    parts.push(sentence.slice(0, end));
    sentence = sentence.slice(end).trimStart();
  }

  parts.push(sentence);
  return parts;
}

function chunkText(text) {
  const units = [];

  for (const paragraph of text.split(/\r?\n[\t ]*\r?\n/)) {
    const normalized = paragraph.replace(/\s+/g, ' ').trim();

    for (const { segment } of sentenceSegmenter.segment(normalized)) {
      units.push(...splitOversizedSentence(segment.trim()));
    }
  }

  const chunks = [];
  let current = [];
  let length = 0;

  for (const unit of units) {
    if (length + 1 + unit.length > chunkSize && current.length > 0) {
      chunks.push(current.join(' '));

      // Carry over only complete units that leave room for the next one.
      const overlapLimit = Math.min(overlap, chunkSize - unit.length - 1);
      let tailStart = current.length;
      length = 0;

      while (tailStart > 0) {
        const previous = current[tailStart - 1];
        const nextLength = length + (length > 0 ? 1 : 0) + previous.length;
        if (nextLength > overlapLimit) break;

        tailStart--;
        length = nextLength;
      }

      current = current.slice(tailStart);
    }

    length += (current.length > 0 ? 1 : 0) + unit.length;
    current.push(unit);
  }

  if (current.length > 0) chunks.push(current.join(' '));
  return chunks;
}

const files = fs
  .readdirSync('extracted', { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.txt'))
  .map((entry) => entry.name)
  .sort();

const chunks = files.flatMap((source) => {
  const text = fs.readFileSync(`extracted/${source}`, 'utf8');
  return chunkText(text).map((content) => ({ source, content }));
});

fs.writeFileSync('chunks.json', JSON.stringify(chunks, null, 2));

console.log(`Created ${chunks.length} chunks from ${files.length} text files`);
