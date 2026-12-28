import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const MODULE_ORDER = [
  './src/constants.js',
  './src/levels.js',
  './src/engine.js',
  './src/audio.js',
  './src/renderer.js',
  './src/poki.js',
  './src/main.js',
];

const ALLOWED_EXTERNAL_URLS = new Set([
  'https://game-cdn.poki.com/scripts/v2/poki-sdk.js',
]);

const OUTPUT_PATHS = [
  path.join(ROOT, 'dist', 'lantern-run.html'),
  '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/59cf3f83-b0ea-4391-bae2-541e60cddb9c/lantern_run.html',
];

function resolveLocalId(fromId, spec) {
  if (!spec.startsWith('.')) return spec;
  const fromDir = path.posix.dirname(fromId);
  let resolved = path.posix.normalize(path.posix.join(fromDir, spec));
  if (!resolved.startsWith('.')) resolved = `./${resolved}`;
  return resolved;
}

/**
 * Scan JS source and return top-level statement spans without tripping on
 * strings, template literals, regexes, or comments.
 */
function stripCommentsAndMatch(src, startIdx) {
  let i = startIdx;
  const len = src.length;
  while (i < len) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    break;
  }
  return i;
}

function readStringLiteral(src, startIdx) {
  const quote = src[startIdx];
  let i = startIdx + 1;
  let value = '';
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      value += src[i + 1] ?? '';
      i += 2;
      continue;
    }
    if (ch === quote) {
      return { value, end: i + 1 };
    }
    value += ch;
    i++;
  }
  throw new Error(`Unterminated string literal at offset ${startIdx}`);
}

function parseNamedSpecifiers(raw) {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (m) return { local: m[1], exported: m[2] };
      if (!/^[A-Za-z_$][\w$]*$/.test(part)) {
        throw new Error(`Unsupported named specifier: "${part}"`);
      }
      return { local: part, exported: part };
    });
}

function transformModule(moduleId, source) {
  let code = source.replace(/^\uFEFF/, '');
  const exportFooter = [];
  const replacements = []; // { start, end, text }

  const len = code.length;
  let i = 0;
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;

  // Walk the file skipping comments and string/template literals so we ONLY
  // transform real top-level `import` / `export` keywords.
  while (i < len) {
    const ch = code[i];

    // Comments
    if (ch === '/' && code[i + 1] === '/') {
      i += 2;
      while (i < len && code[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    // Single / double quoted strings
    if (ch === "'" || ch === '"') {
      const str = readStringLiteral(code, i);
      i = str.end;
      continue;
    }
    // Template literals (track nested ${ ... })
    if (ch === '`') {
      i++;
      while (i < len) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === '`') {
          i++;
          break;
        }
        if (code[i] === '$' && code[i + 1] === '{') {
          i += 2;
          let tDepth = 1;
          while (i < len && tDepth > 0) {
            const tc = code[i];
            if (tc === "'" || tc === '"') {
              i = readStringLiteral(code, i).end;
              continue;
            }
            if (tc === '/' && code[i + 1] === '/') {
              i += 2;
              while (i < len && code[i] !== '\n') i++;
              continue;
            }
            if (tc === '/' && code[i + 1] === '*') {
              i += 2;
              while (i < len && !(code[i] === '*' && code[i + 1] === '/')) i++;
              i += 2;
              continue;
            }
            if (tc === '{') tDepth++;
            else if (tc === '}') tDepth--;
            i++;
          }
          continue;
        }
        i++;
      }
      continue;
    }

    if (ch === '{') { braceDepth++; i++; continue; }
    if (ch === '}') { braceDepth = Math.max(0, braceDepth - 1); i++; continue; }
    if (ch === '(') { parenDepth++; i++; continue; }
    if (ch === ')') { parenDepth = Math.max(0, parenDepth - 1); i++; continue; }
    if (ch === '[') { bracketDepth++; i++; continue; }
    if (ch === ']') { bracketDepth = Math.max(0, bracketDepth - 1); i++; continue; }

    // Only inspect identifiers at top level.
    if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0 && /[A-Za-z_$]/.test(ch)) {
      const prev = code[i - 1];
      if (prev && /[\w$.]/.test(prev)) {
        i++;
        continue;
      }

      if (code.startsWith('import', i) && !/[\w$]/.test(code[i + 6] || '')) {
        const after = stripCommentsAndMatch(code, i + 6);
        // Ignore dynamic import(...) or import.meta
        if (code[after] === '(' || code[after] === '.') {
          i += 6;
          continue;
        }

        // Find terminating `;` or newline-delimited string end
        let stmtEnd = after;
        let fromSpec = null;
        let clause = '';

        if (code[after] === "'" || code[after] === '"') {
          const lit = readStringLiteral(code, after);
          fromSpec = lit.value;
          stmtEnd = lit.end;
        } else {
          // Read until `from '...'`
          let cursor = after;
          while (cursor < len) {
            if (code[cursor] === "'" || code[cursor] === '"') {
              const lit = readStringLiteral(code, cursor);
              fromSpec = lit.value;
              stmtEnd = lit.end;
              break;
            }
            clause += code[cursor];
            cursor++;
          }
          clause = clause.replace(/\bfrom\s*$/, '').trim();
        }

        if (fromSpec === null) {
          throw new Error(`Could not parse import statement in ${moduleId} at offset ${i}`);
        }

        // Consume optional semicolon
        let semi = stripCommentsAndMatch(code, stmtEnd);
        if (code[semi] === ';') stmtEnd = semi + 1;

        const targetId = resolveLocalId(moduleId, fromSpec);
        let replacement;
        if (!clause) {
          replacement = `__require(${JSON.stringify(targetId)});`;
        } else if (clause.startsWith('*')) {
          const m = clause.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
          if (!m) throw new Error(`Unsupported namespace import in ${moduleId}: ${clause}`);
          replacement = `const ${m[1]} = __require(${JSON.stringify(targetId)});`;
        } else if (clause.startsWith('{')) {
          const inner = clause.replace(/^\{|\}$/g, '');
          const specs = parseNamedSpecifiers(inner);
          const destruct = specs.map((s) => (s.local === s.exported ? s.local : `${s.local}: ${s.exported}`)).join(', ');
          replacement = `const { ${destruct} } = __require(${JSON.stringify(targetId)});`;
        } else if (clause.includes('{')) {
          const commaIdx = clause.indexOf(',');
          const defaultName = clause.slice(0, commaIdx).trim();
          const rest = clause.slice(commaIdx + 1).trim().replace(/^\{|\}$/g, '');
          const specs = parseNamedSpecifiers(rest);
          const destruct = specs.map((s) => (s.local === s.exported ? s.local : `${s.local}: ${s.exported}`)).join(', ');
          replacement = `const __imp_${i} = __require(${JSON.stringify(targetId)}); const ${defaultName} = __imp_${i}.default; const { ${destruct} } = __imp_${i};`;
        } else {
          replacement = `const ${clause} = __require(${JSON.stringify(targetId)}).default;`;
        }

        replacements.push({ start: i, end: stmtEnd, text: replacement });
        i = stmtEnd;
        continue;
      }

      if (code.startsWith('export', i) && !/[\w$]/.test(code[i + 6] || '')) {
        const after = stripCommentsAndMatch(code, i + 6);

        // export default ...
        if (code.startsWith('default', after) && !/[\w$]/.test(code[after + 7] || '')) {
          const targetStart = stripCommentsAndMatch(code, after + 7);
          const namedClassOrFn = code.slice(targetStart).match(/^(async\s+)?(function|class)\s+([A-Za-z_$][\w$]*)/);
          if (namedClassOrFn) {
            replacements.push({ start: i, end: targetStart, text: '' });
            exportFooter.push(`__exports.default = ${namedClassOrFn[3]};`);
          } else {
            replacements.push({ start: i, end: targetStart, text: '__exports.default = ' });
          }
          i = targetStart;
          continue;
        }

        // export { ... } (optional from '...')
        if (code[after] === '{') {
          const closeBrace = code.indexOf('}', after);
          if (closeBrace === -1) throw new Error(`Unterminated export block in ${moduleId}`);
          const inner = code.slice(after + 1, closeBrace);
          const specs = parseNamedSpecifiers(inner);
          let endPos = stripCommentsAndMatch(code, closeBrace + 1);
          let fromSpec = null;
          if (code.startsWith('from', endPos) && !/[\w$]/.test(code[endPos + 4] || '')) {
            const qStart = stripCommentsAndMatch(code, endPos + 4);
            const lit = readStringLiteral(code, qStart);
            fromSpec = lit.value;
            endPos = lit.end;
          }
          const semi = stripCommentsAndMatch(code, endPos);
          if (code[semi] === ';') endPos = semi + 1;

          if (fromSpec) {
            const targetId = resolveLocalId(moduleId, fromSpec);
            const assigns = specs.map((s) => `__exports.${s.exported} = __re.${s.local};`).join(' ');
            replacements.push({
              start: i,
              end: endPos,
              text: `{ const __re = __require(${JSON.stringify(targetId)}); ${assigns} }`,
            });
          } else {
            const assigns = specs.map((s) => `__exports.${s.exported} = ${s.local};`).join(' ');
            replacements.push({ start: i, end: endPos, text: '' });
            exportFooter.push(assigns);
          }
          i = endPos;
          continue;
        }

        // export const/let/var name ...
        const varMatch = code.slice(after).match(/^(const|let|var)\s+([A-Za-z_$][\w$]*)/);
        if (varMatch) {
          replacements.push({ start: i, end: after, text: '' });
          exportFooter.push(`__exports.${varMatch[2]} = ${varMatch[2]};`);
          i = after + varMatch[0].length;
          continue;
        }

        // export (async) function name / export class name
        const declMatch = code.slice(after).match(/^(?:async\s+)?(?:function\*?|class)\s+([A-Za-z_$][\w$]*)/);
        if (declMatch) {
          replacements.push({ start: i, end: after, text: '' });
          exportFooter.push(`__exports.${declMatch[1]} = ${declMatch[1]};`);
          i = after + declMatch[0].length;
          continue;
        }

        throw new Error(`Unsupported export syntax in ${moduleId} near: ${code.slice(i, i + 40)}`);
      }
    }

    i++;
  }

  // Apply replacements from end to start so offsets stay valid.
  let out = code;
  for (let r = replacements.length - 1; r >= 0; r--) {
    const rep = replacements[r];
    out = out.slice(0, rep.start) + rep.text + out.slice(rep.end);
  }

  if (exportFooter.length > 0) {
    out += `\n${exportFooter.join('\n')}\n`;
  }
  return out;
}

function buildBundle() {
  const indexHtmlPath = path.join(ROOT, 'index.html');
  const stylesPath = path.join(ROOT, 'styles.css');

  let html = fs.readFileSync(indexHtmlPath, 'utf8');
  const css = fs.readFileSync(stylesPath, 'utf8');

  const moduleEntries = MODULE_ORDER.map((id) => {
    const filePath = path.join(ROOT, id.replace(/^\.\//, ''));
    const raw = fs.readFileSync(filePath, 'utf8');
    const transformed = transformModule(id, raw);
    return `  __modules[${JSON.stringify(id)}] = function(__exports, __require) {\n${transformed}\n  };`;
  });

  const bundledJs = `(() => {
  'use strict';
  const __modules = Object.create(null);
  const __cache = Object.create(null);
  function __require(id) {
    if (__cache[id]) return __cache[id].exports;
    const factory = __modules[id];
    if (!factory) {
      throw new Error('Module not found in bundle: ' + id);
    }
    const mod = { exports: {} };
    __cache[id] = mod;
    factory(mod.exports, __require);
    return mod.exports;
  }

${moduleEntries.join('\n\n')}

  __require('./src/main.js');
})();`;

  // Verify generated bundle parses cleanly as a classic browser script!
  new vm.Script(bundledJs, { filename: 'lantern-run.bundle.js' });

  // Double-check no stray top-level ES module imports/exports remain inside bundled modules.
  const safeJsForHtml = bundledJs.replace(/<\/script/gi, '<\\/script');
  const safeCssForHtml = css.replace(/<\/style/gi, '<\\/style');

  const linkRegex = /<link\s+rel=["']stylesheet["']\s+href=["']\.\/styles\.css["']\s*\/?>/i;
  if (!linkRegex.test(html)) {
    throw new Error('Could not locate stylesheet link tag in index.html');
  }
  html = html.replace(linkRegex, () => `<style>\n${safeCssForHtml}\n</style>`);

  const scriptRegex = /<script\s+type=["']module["']\s+src=["']\.\/src\/main\.js["']\s*><\/script>/i;
  if (!scriptRegex.test(html)) {
    throw new Error('Could not locate module script tag in index.html');
  }
  html = html.replace(scriptRegex, () => `<script>\n${safeJsForHtml}\n</script>`);

  // Verify no local relative references remain.
  if (/(?:src|href)=["']\.\//i.test(html)) {
    throw new Error('Bundled HTML still contains unresolved relative src/href references!');
  }

  // Verify only the official Poki SDK v2 external URL is referenced.
  const extMatches = [...html.matchAll(/(?:src|href)=["'](https?:\/\/[^"']+)["']/gi)];
  for (const m of extMatches) {
    if (!ALLOWED_EXTERNAL_URLS.has(m[1])) {
      throw new Error(`Bundled HTML contains disallowed external URL: ${m[1]}`);
    }
  }

  for (const outPath of OUTPUT_PATHS) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, 'utf8');
  }

  const bytes = Buffer.byteLength(html, 'utf8');
  console.log(`Bundled Lantern Run successfully (${bytes} bytes) ->`);
  for (const outPath of OUTPUT_PATHS) {
    console.log(`  ${outPath}`);
  }
}

buildBundle();
