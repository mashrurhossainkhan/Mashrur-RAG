const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const cheerio = require('cheerio');

const documentsDir = path.join(__dirname, 'documents');
const outputDir = path.join(__dirname, 'extracted');
const textTypes = new Set([
  '.txt', '.md', '.csv', '.json', '.yaml', '.yml', '.xml',
  '.sh', '.py', '.js', '.sql', '.eml',
]);
const imageTypes = new Set(['.png', '.jpg', '.jpeg', '.tif', '.tiff']);
const wordTypes = new Set(['.doc', '.docx', '.rtf', '.odt']);
const counts = { extracted: 0, archives: 0, partial: 0, empty: 0, skipped: 0, failed: 0 };

let scratch;
let macReader;
let macReaderError;

function run(command, args) {
  const result = spawnSync(command, args, {
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) throw new Error(path.basename(command) + ': ' + result.error.code);
  if (result.status !== 0) {
    throw new Error(path.basename(command) + ' exited with ' + (result.signal || result.status));
  }
  return result;
}

function readNative(file, format) {
  if (macReaderError) throw macReaderError;
  if (!macReader) {
    const binary = path.join(scratch, 'extract-macos');
    try {
      run('clang', [
        '-fobjc-arc', path.join(__dirname, 'extract-macos.m'),
        '-framework', 'AppKit', '-framework', 'ImageIO',
        '-framework', 'PDFKit', '-framework', 'Vision', '-o', binary,
      ]);
    } catch (error) {
      macReaderError = error;
      throw error;
    }
    macReader = binary;
  }
  const result = run(macReader, [format, file]);
  const warning = result.stderr.toString('utf8')
    .split('\n')
    .filter(line => /^Page \d+:/.test(line))
    .join(' ');
  return { text: result.stdout.toString('utf8'), warning };
}

function extractHTML(html) {
  const $ = cheerio.load(html);
  $('script, style, template, nav, footer, .site-header, .skip-link, [hidden], [aria-hidden="true"]').remove();
  const content = $('main').length ? $('main').first() : $('body');
  const heading = content.find('h1').first();
  const title = (heading.text() || $('title').first().text()).replace(/\s+/g, ' ').trim();
  heading.remove();
  content.find('img[alt]').each((_, image) => {
    $(image).replaceWith($('<span>').text($(image).attr('alt')));
  });
  content.find('address, article, blockquote, dd, div, dt, figcaption, h1, h2, h3, h4, h5, h6, li, p, pre, section, tr')
    .before('\n').after('\n');
  content.find('td + td, th + td, th + th, td + th').before(' | ');
  content.find('br').replaceWith('\n');
  return [title, content.text().replace(/\n{3,}/g, '\n\n').trim()].filter(Boolean).join('\n\n');
}

function listArchive(file) {
  return run('unzip', ['-Z1', file]).stdout.toString('utf8').split(/\r?\n/).filter(Boolean);
}

function readMember(file, member) {
  const pattern = member.replace(/([[\]*?\\])/g, '\\$1');
  return run('unzip', ['-p', file, pattern]).stdout;
}

function readText(file, extension) {
  if (wordTypes.has(extension)) {
    return { text: run('textutil', ['-convert', 'txt', '-stdout', file]).stdout.toString('utf8') };
  }
  if (extension === '.pdf') return readNative(file, 'pdf');
  if (imageTypes.has(extension)) return readNative(file, 'image');

  const text = fs.readFileSync(file, 'utf8');
  if (extension === '.html' || extension === '.htm') return { text: extractHTML(text) };
  if (extension === '.eml') {
    const bodyStart = /\r?\n\r?\n/.exec(text);
    return { text: bodyStart ? text.slice(bodyStart.index + bodyStart[0].length) : text };
  }
  return { text };
}

function outputName(source) {
  if (/^blog\d+\.html$/.test(source)) return source.replace(/\.html$/, '.txt');
  const slug = source.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 150);
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 16);
  return slug + '-' + hash + '.txt';
}

function report(status, source, detail = '') {
  counts[status]++;
  console.log(status + ' ' + JSON.stringify(source) + (detail ? ' (' + detail + ')' : ''));
}

function withMember(archive, member, callback) {
  const file = path.join(scratch, 'archive-member' + path.extname(member).toLowerCase());
  fs.writeFileSync(file, readMember(archive, member), { mode: 0o600 });
  try {
    return callback(file);
  } finally {
    fs.unlinkSync(file);
  }
}

function processFile(file, source) {
  const extension = path.extname(source).toLowerCase();
  if (['.pem', '.key', '.p12', '.pfx', '.ppk'].includes(extension)) {
    report('skipped', source, 'credential file');
    return;
  }

  let result;
  try {
    if (extension === '.zip') {
      const entries = listArchive(file);
      report('archives', source, 'member results follow');
      for (const member of entries.filter(entry => !entry.endsWith('/'))) {
        const memberSource = source + '/' + member;
        if (member.split('/').some(part => part.startsWith('.')) || /\.zip$/i.test(member)) {
          report('skipped', memberSource, 'hidden, unsafe path, or nested archive');
          continue;
        }
        if (!supports(path.extname(member).toLowerCase())) {
          report('skipped', memberSource, 'unsupported or credential file');
          continue;
        }
        try {
          withMember(file, member, extracted => processFile(extracted, memberSource));
        } catch (error) {
          report('failed', memberSource, error.message);
        }
      }
      return;
    }

    if (extension === '.pages') {
      const preview = listArchive(file).find(member => /^(?:QuickLook\/)?preview\.pdf$/i.test(member));
      result = preview
        ? withMember(file, preview, extracted => readNative(extracted, 'pdf'))
        : { skip: 'no PDF preview; export from Pages to PDF or DOCX' };
    } else if (supports(extension)) {
      if (fs.statSync(file).size === 0) {
        report('empty', source, 'zero-byte file');
        return;
      }
      result = readText(file, extension);
    } else {
      result = { skip: 'unsupported format' };
    }

    if (result.skip) {
      report('skipped', source, result.skip);
    } else if (!result.text.trim()) {
      report(result.warning ? 'failed' : 'empty', source, result.warning || 'no readable text');
    } else {
      const temporary = path.join(scratch, 'output.txt');
      fs.writeFileSync(temporary, result.text.trim() + '\n', { mode: 0o600 });
      fs.renameSync(temporary, path.join(outputDir, outputName(source)));
      report(result.warning ? 'partial' : 'extracted', source, result.warning);
    }
  } catch (error) {
    report('failed', source, error.message);
  }
}

function supports(extension) {
  return ['.html', '.htm', '.pdf', '.pages'].includes(extension)
    || textTypes.has(extension) || imageTypes.has(extension) || wordTypes.has(extension);
}

function walk(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    const source = path.relative(documentsDir, file);
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) {
      report('skipped', source, 'hidden file or symbolic link');
    } else if (entry.isDirectory()) {
      walk(file);
    } else if (entry.isFile()) {
      processFile(file, source);
    } else {
      report('skipped', source, 'unsupported filesystem entry');
    }
  }
}

try {
  fs.mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  scratch = fs.mkdtempSync(path.join(__dirname, '.extract-'));
  walk(documentsDir);
} catch (error) {
  report('failed', 'extractor', error.message);
} finally {
  if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
}

console.log(Object.entries(counts).map(([status, count]) => status + ': ' + count).join(', '));
process.exitCode = counts.failed || counts.partial ? 1 : 0;
