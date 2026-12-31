/**
 * One-time Knowledge Base chunking & pgvector ingestion script.
 *
 * Usage:
 *   node --env-file=.env.local scripts/ingest-kb.mjs
 *   node scripts/ingest-kb.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

const EMBEDDING_MODEL = 'gemini-embedding-001';
const EMBEDDING_DIMENSIONS = 768;
const TARGET_MIN_TOKENS = 300;
const TARGET_MAX_TOKENS = 500;

function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}

function getLastSentence(text) {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const matches = cleaned.match(/[^.!?]+[.!?]+/g);
  if (!matches || matches.length === 0) return '';
  return matches[matches.length - 1].trim();
}

function isPlainTextSubheading(line, prevLine, nextLine) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 70 || trimmed.length < 4) return false;
  if (/[.!?,:;]$/.test(trimmed)) return false;
  if (/^[|•\-*\d]/.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('@')) return false;
  if (/^(Week|Module|Day|Phase)\s+\d+/i.test(trimmed)) return true;
  if (!nextLine || !nextLine.trim()) return false;
  // Require a blank line or heading before it, or clear multi-word title followed by long prose
  const words = trimmed.split(/\s+/);
  const hasPrevBreak = !prevLine || !prevLine.trim();
  if (
    hasPrevBreak &&
    words.length >= 2 &&
    words.length <= 8 &&
    /^[A-Z]/.test(trimmed) &&
    nextLine.trim().length > 60
  ) {
    return true;
  }
  return false;
}

/**
 * Split a markdown or plain-text document into topic blocks by headings, preserving tables whole.
 */
function parseSections(markdown) {
  const lines = markdown.split(/\r?\n/);
  const headingStack = [];
  const sections = [];

  let currentPage = null;
  let buffer = [];

  const flush = () => {
    const text = buffer.join('\n').trim();
    if (text) {
      sections.push({
        sectionPath:
          headingStack.length > 0
            ? headingStack.map((h) => h.title).join(' > ')
            : 'General',
        page: currentPage,
        rawText: text,
      });
    }
    buffer = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const pageMatch =
      line.match(/<!--\s*page:\s*(\d+)\s*-->/i) ||
      line.match(/^page\s+(\d+)\s*$/i);
    if (pageMatch) {
      currentPage = Number(pageMatch[1]);
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flush();
      const level = headingMatch[1].length;
      const title = headingMatch[2].trim();
      while (
        headingStack.length > 0 &&
        headingStack[headingStack.length - 1].level >= level
      ) {
        headingStack.pop();
      }
      headingStack.push({ level, title });
      continue;
    }

    const numberedTopMatch = line.trim().match(/^(\d+)\.\s{1,4}([A-Z].{2,70})$/);
    if (numberedTopMatch && !/[.!?]$/.test(line.trim())) {
      flush();
      while (
        headingStack.length > 0 &&
        headingStack[headingStack.length - 1].level >= 1
      ) {
        headingStack.pop();
      }
      headingStack.push({ level: 1, title: line.trim().replace(/\s+/g, ' ') });
      continue;
    }

    if (isPlainTextSubheading(line, lines[i - 1], lines[i + 1])) {
      flush();
      while (
        headingStack.length > 0 &&
        headingStack[headingStack.length - 1].level >= 2
      ) {
        headingStack.pop();
      }
      headingStack.push({ level: 2, title: line.trim() });
      continue;
    }

    buffer.push(line);
  }
  flush();

  return sections;
}

/**
 * Group lines into atomic blocks so markdown tables are never split across chunks.
 */
function splitIntoAtomicBlocks(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('|')) {
      const tableLines = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i]);
        i += 1;
      }
      blocks.push({ type: 'table', text: tableLines.join('\n').trim() });
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('|')
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: 'text', text: paraLines.join('\n').trim() });
  }

  return blocks;
}

export function chunkKnowledgeBase(markdown) {
  const sections = parseSections(markdown);
  const chunks = [];
  let chunkIndex = 0;

  for (const sec of sections) {
    const blocks = splitIntoAtomicBlocks(sec.rawText);
    let currentBlocks = [];
    let currentTokens = 0;
    let prevOverlapSentence = '';

    const emitChunk = () => {
      if (currentBlocks.length === 0) return;
      const body = currentBlocks.join('\n\n').trim();
      const prefix = sec.sectionPath;
      const overlapPrefix = prevOverlapSentence ? `${prevOverlapSentence}\n\n` : '';
      const content = `${prefix}\n\n${overlapPrefix}${body}`.trim();

      chunks.push({
        section: sec.sectionPath,
        page: sec.page,
        chunk_index: chunkIndex++,
        content,
        estimatedTokens: estimateTokens(content),
      });

      prevOverlapSentence = getLastSentence(body);
      currentBlocks = [];
      currentTokens = 0;
    };

    for (const block of blocks) {
      const blockTokens = estimateTokens(block.text);

      // Keep tables whole inside one chunk
      if (block.type === 'table') {
        if (currentTokens + blockTokens > TARGET_MAX_TOKENS && currentBlocks.length > 0) {
          emitChunk();
        }
        currentBlocks.push(block.text);
        currentTokens += blockTokens;
        if (currentTokens >= TARGET_MIN_TOKENS) {
          emitChunk();
        }
        continue;
      }

      if (currentTokens + blockTokens > TARGET_MAX_TOKENS && currentBlocks.length > 0) {
        emitChunk();
      }
      // If a single text block exceeds TARGET_MAX_TOKENS, split by sentences
      if (block.type === 'text' && blockTokens > TARGET_MAX_TOKENS) {
        const sentences = block.text.match(/[^.!?]+[.!?]+(?:\s|$)/g) ?? [block.text];
        let part = '';
        for (const s of sentences) {
          if (estimateTokens(part + s) > TARGET_MAX_TOKENS && part.trim()) {
            currentBlocks.push(part.trim());
            emitChunk();
            part = s;
          } else {
            part += s;
          }
        }
        if (part.trim()) {
          currentBlocks.push(part.trim());
          currentTokens += estimateTokens(part);
        }
      } else {
        currentBlocks.push(block.text);
        currentTokens += blockTokens;
      }
    }

    emitChunk();
  }

  // Merge tiny trailing chunks (< 120 tokens) into previous chunk if same top-level section
  const merged = [];
  for (const ch of chunks) {
    const prev = merged[merged.length - 1];
    const sameTop =
      prev &&
      prev.section.split(' > ')[0] === ch.section.split(' > ')[0];
    if (
      prev &&
      sameTop &&
      ch.estimatedTokens < 120 &&
      prev.estimatedTokens + ch.estimatedTokens <= TARGET_MAX_TOKENS + 80
    ) {
      prev.content = `${prev.content}\n\n${ch.content}`;
      prev.estimatedTokens = estimateTokens(prev.content);
    } else {
      merged.push(ch);
    }
  }

  return merged.map((c, idx) => ({ ...c, chunk_index: idx }));
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const kbPath = path.join(process.cwd(), 'knowledge-base.md');
  if (!fs.existsSync(kbPath)) {
    console.error('knowledge-base.md not found in project root.');
    process.exit(1);
  }

  const markdown = fs.readFileSync(kbPath, 'utf-8');
  const chunks = chunkKnowledgeBase(markdown);

  if (chunks.length === 0) {
    console.error('No chunks produced from knowledge-base.md.');
    process.exit(1);
  }

  const lengths = chunks.map((c) => c.estimatedTokens);
  const shortest = Math.min(...lengths);
  const longest = Math.max(...lengths);

  console.log(`Chunks created: ${chunks.length}`);
  console.log(`Shortest chunk: ~${shortest} tokens`);
  console.log(`Longest chunk: ~${longest} tokens`);

  if (dryRun) {
    console.log('Dry run complete (no embeddings or database writes).');
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!apiKey || !supabaseUrl || !supabaseKey) {
    console.error(
      'Missing GEMINI_API_KEY, SUPABASE_URL, or SUPABASE_SERVICE_ROLE_KEY. Run with --dry-run to preview chunking without credentials.'
    );
    process.exit(1);
  }

  const baseUrl =
    process.env.GEMINI_BASE_URL?.trim() ||
    (apiKey.startsWith('sk-')
      ? 'https://fde-talent-hunt-geminikeys.onrender.com'
      : undefined);
  const ai = baseUrl
    ? new GoogleGenAI({ apiKey, httpOptions: { baseUrl } })
    : new GoogleGenAI({ apiKey });
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Clear existing chunks before re-ingesting
  const { error: delErr } = await supabase
    .from('kb_chunks')
    .delete()
    .neq('chunk_index', -1);
  if (delErr) throw delErr;

  let totalTokens = 0;
  let estimatedCount = 0;

  for (const chunk of chunks) {
    const embRes = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: chunk.content,
      config: { outputDimensionality: EMBEDDING_DIMENSIONS },
    });

    const values = embRes.embeddings?.[0]?.values;
    if (!values || values.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Unexpected embedding dimension for chunk ${chunk.chunk_index}`
      );
    }

    const apiTokens =
      embRes.usageMetadata?.promptTokenCount ??
      embRes.usageMetadata?.totalTokenCount ??
      embRes.embeddings?.[0]?.statistics?.tokenCount;
    if (typeof apiTokens === 'number' && apiTokens > 0) {
      totalTokens += apiTokens;
    } else {
      totalTokens += estimateTokens(chunk.content);
      estimatedCount += 1;
    }

    const { error: insErr } = await supabase.from('kb_chunks').insert({
      section: chunk.section,
      page: chunk.page,
      chunk_index: chunk.chunk_index,
      content: chunk.content,
      embedding: values,
    });
    if (insErr) throw insErr;
  }

  console.log(
    `Ingested ${chunks.length} chunks into Supabase kb_chunks (~${totalTokens} tokens${estimatedCount > 0 ? `, ${estimatedCount} estimated` : ''}).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
