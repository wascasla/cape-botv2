import fs from 'fs';
import path from 'path';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { cleanHtmlAndGetText } from './scraper.js';

/**
 * Parses a local HTML or HTM file using scraper cleaning helpers
 * @param {string} filePath 
 * @returns {Promise<{title: string, text: string}>}
 */
export async function parseHtmlFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const filename = path.basename(filePath);
  
  try {
    const { title, text } = cleanHtmlAndGetText(content);
    return {
      title: title || filename,
      text: text
    };
  } catch (err) {
    throw new Error(`Failed to parse HTML file: ${err.message}`);
  }
}

/**
 * Parses a local text file (.txt, .md, .json)
 * @param {string} filePath 
 * @returns {Promise<{title: string, text: string}>}
 */
export async function parseTextFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const filename = path.basename(filePath);
  
  if (filePath.endsWith('.json')) {
    try {
      const parsed = JSON.parse(content);
      return {
        title: filename,
        text: typeof parsed === 'object' ? JSON.stringify(parsed, null, 2) : content
      };
    } catch (e) {
      // Fallback to plain text if JSON is malformed
    }
  }

  return {
    title: filename,
    text: content
  };
}

/**
 * Parses a local PDF file
 * @param {string} filePath 
 * @returns {Promise<{title: string, text: string, pages: number}>}
 */
export async function parsePdfFile(filePath) {
  const dataBuffer = fs.readFileSync(filePath);
  const filename = path.basename(filePath);
  
  try {
    const data = await pdfParse(dataBuffer);
    return {
      title: filename,
      text: data.text,
      pages: data.numpages
    };
  } catch (err) {
    throw new Error(`Failed to parse PDF file: ${err.message}`);
  }
}

/**
 * Semantic chunking algorithm.
 * Splits text into chunks of ~chunkSize characters, with an overlap of ~overlap.
 * Tries to split at clean sentence or paragraph boundaries.
 * @param {string} text - Cleaned input text
 * @param {object} metadata - Base metadata to attach (e.g. title, url, path)
 * @param {number} chunkSize - Max characters per chunk (default 600)
 * @param {number} overlap - Overlapping characters between adjacent chunks (default 100)
 */
export function chunkText(text, metadata = {}, chunkSize = 600, overlap = 100) {
  if (!text || typeof text !== 'string') return [];
  
  // Clean double-spacing and standard cleaning
  const cleanText = text.replace(/\s+/g, ' ').trim();
  const chunks = [];
  
  // Split into rough sentence segments
  // We match sentences ending in . or ? or ! followed by a space
  const sentenceEndings = /(?<=[.?!])\s+/g;
  const sentences = cleanText.split(sentenceEndings);
  
  let currentChunk = '';
  
  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i].trim();
    if (!sentence) continue;
    
    // If a single sentence is abnormally long, chunk it by characters instead
    if (sentence.length > chunkSize) {
      // Flush current chunk if it has content
      if (currentChunk.trim()) {
        chunks.push({
          text: currentChunk.trim(),
          metadata
        });
        currentChunk = '';
      }
      
      // Slice the huge sentence character-by-character
      let startIdx = 0;
      while (startIdx < sentence.length) {
        const slice = sentence.slice(startIdx, startIdx + chunkSize);
        chunks.push({
          text: slice.trim(),
          metadata
        });
        startIdx += (chunkSize - overlap);
      }
      continue;
    }
    
    // If adding this sentence would exceed the chunk size limit:
    if (currentChunk.length + sentence.length + 1 > chunkSize) {
      chunks.push({
        text: currentChunk.trim(),
        metadata
      });
      
      // Implement overlay: backtrack and grab previous sentences if possible to populate the overlay
      // Simple overlay construction: use trailing part of currentChunk
      const overlayText = currentChunk.slice(-overlap);
      // Find the last spaces to avoid breaking a word
      const cutPoint = overlayText.indexOf(' ');
      const cleanOverlay = cutPoint !== -1 ? overlayText.substring(cutPoint).trim() : overlayText;
      
      currentChunk = cleanOverlay + ' ' + sentence;
    } else {
      currentChunk = currentChunk ? currentChunk + ' ' + sentence : sentence;
    }
  }
  
  // Push the final chunk if it contains text
  if (currentChunk.trim()) {
    chunks.push({
      text: currentChunk.trim(),
      metadata
    });
  }
  
  return chunks;
}
