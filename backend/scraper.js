import { chromium } from 'playwright';
import * as cheerio from 'cheerio';
import crypto from 'crypto';
import { db } from './db.js';

// Generate text content hash to detect changes
export function computeHash(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

// Utility to sleep between requests
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Format relative URLs into absolute ones
function normalizeUrl(baseUrl, relativeUrl) {
  try {
    const resolved = new URL(relativeUrl, baseUrl);
    // Remove hash/anchor and trailing slashes to avoid duplicate crawling
    resolved.hash = '';
    let result = resolved.toString();
    if (result.endsWith('/')) {
      result = result.slice(0, -1);
    }
    return result;
  } catch (e) {
    return null;
  }
}

// Extract main text content from a page, cleaning up clutter
export function cleanHtmlAndGetText(html) {
  const $ = cheerio.load(html);
  
  // Remove interactive and boilerplate elements to optimize tokens
  $('script, style, noscript, iframe, svg, head, header, footer, nav, .navbar, #navbar, .menu, #menu, .sidebar, #sidebar, .footer, #footer, .header, #header, .ad, .advertisement').remove();
  
  // Remove links that look like standard footer/nav menus
  $('a').each((i, el) => {
    const text = $(el).text().toLowerCase();
    if (text.includes('contacto') || text.includes('términos') || text.includes('privacidad') || text.includes('legal') || text.includes('redes sociales')) {
      $(el).remove();
    }
  });

  // Extract page title
  const pageTitle = $('title').text().trim() || $('h1').first().text().trim() || 'Página Web';

  // Get raw text and clean excessive whitespace
  let rawText = $('body').text();
  
  // Clean text structure
  let text = rawText
    .replace(/[\t\r]/g, ' ')                  // Remove tabs and returns
    .replace(/\s+/g, ' ')                     // Compress multiple spaces into one
    .replace(/\n\s*\n+/g, '\n\n')             // Compress multiple newlines
    .trim();

  return { title: pageTitle, text };
}

// Extract links from a rendered page's HTML
function extractLinks(html, pageUrl, baseDomain) {
  const $ = cheerio.load(html);
  const links = [];

  $('a[href]').each((i, el) => {
    const href = $(el).attr('href');
    const absoluteUrl = normalizeUrl(pageUrl, href);
    if (absoluteUrl) {
      try {
        const parsedAbsolute = new URL(absoluteUrl);
        
        // Only follow links on the SAME domain
        const isSameDomain = parsedAbsolute.hostname === baseDomain || parsedAbsolute.hostname.endsWith('.' + baseDomain);
        
        // Ignore static resources/files
        const isFile = /\.(pdf|zip|jpg|jpeg|png|gif|docx|doc|xls|xlsx|ppt|pptx|mp3|mp4|avi|exe|dmg)$/i.test(parsedAbsolute.pathname);
        
        if (isSameDomain && !isFile) {
          links.push(absoluteUrl);
        }
      } catch (err) {
        // ignore invalid link formats
      }
    }
  });

  return [...new Set(links)];
}

/**
 * Crawl a specific URL using a Playwright browser page and extract info.
 * Shares a single browser context across all pages for performance.
 * @param {import('playwright').BrowserContext} context - Playwright browser context
 * @param {string} url - URL to crawl
 * @param {string} baseDomain - The root domain to restrict crawling to
 */
async function fetchPage(context, url, baseDomain) {
  const page = await context.newPage();
  
  try {
    const response = await page.goto(url, {
      waitUntil: 'load',
      timeout: 30000,
    });

    const statusCode = response ? response.status() : 0;

    // Wait for dynamic content (React/Vue/Angular SPA rendering)
    try {
      // Wait for content to appear inside common SPA root containers
      await page.waitForSelector('body *:not(script):not(style)', { timeout: 6000 });
    } catch (e) {
      // If no content appears in time, wait a short grace period anyway
      await sleep(1500);
    }

    // Get the fully rendered HTML (post-JS execution)
    const html = await page.content();

    const { title, text } = cleanHtmlAndGetText(html);
    const links = extractLinks(html, url, baseDomain);

    return { title, text, links, status: statusCode };
  } finally {
    await page.close();
  }
}

/**
 * Scrapes a site recursively up to maxDepth using a headless Playwright browser.
 * Handles static HTML sites, React/Vue/Angular SPAs, and Cloudflare-protected pages.
 * @param {string} startUrl - Root URL
 * @param {number} maxDepth - Max crawl recursion depth (0 = only the starting URL)
 * @param {string} sourceId - ID of the source in the database (for logs/status updates)
 */
export async function scrapeWebsite(startUrl, maxDepth = 1, sourceId = null) {
  const queue = [{ url: startUrl, depth: 0 }];
  const visited = new Set();
  const scrapedPages = [];
  const baseDomain = new URL(startUrl).hostname;

  if (sourceId) {
    db.updateSource(sourceId, { status: 'indexing', errorMessage: null });
    db.addLog(`Iniciando rastreo de la web: ${startUrl} (Profundidad máx: ${maxDepth})`, 'info');
  }

  // Launch a single browser instance for all pages in this crawl (efficient)
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  // Create a persistent context with realistic browser fingerprint
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 720 },
    locale: 'es-ES',
    extraHTTPHeaders: {
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    },
  });

  try {
    while (queue.length > 0) {
      const { url, depth } = queue.shift();

      if (visited.has(url)) continue;
      visited.add(url);

      if (sourceId) {
        db.addLog(`Rastreando [Profundidad ${depth}]: ${url}`, 'info');
      }

      try {
        // Be polite: wait 800ms between page requests to avoid overloading the site
        if (visited.size > 1) {
          await sleep(800);
        }

        const pageData = await fetchPage(context, url, baseDomain);
        
        if (pageData.text && pageData.text.length > 50) {
          scrapedPages.push({
            url,
            title: pageData.title,
            text: pageData.text,
            depth,
          });
        } else {
          console.warn(`[Scraper] Skipped empty page: ${url} (${pageData.text?.length ?? 0} chars)`);
          if (sourceId) {
            db.addLog(`Se omitió la página vacía (sin contenido): ${url}`, 'warn');
          }
        }

        // If we haven't reached maximum depth, add newly discovered links to queue
        if (depth < maxDepth) {
          for (const link of pageData.links) {
            if (!visited.has(link) && !queue.some(q => q.url === link)) {
              queue.push({ url: link, depth: depth + 1 });
            }
          }
        }

      } catch (err) {
        const errMsg = `Error rastreando subpágina ${url}: ${err.message}`;
        console.error(errMsg);
        if (depth === 0) {
          // If the main starting URL fails, fail the entire scrape
          throw err;
        } else if (sourceId) {
          db.addLog(errMsg, 'warn');
        }
      }
    }
  } finally {
    // Always close the browser cleanly regardless of success or failure
    await browser.close();
  }

  return scrapedPages;
}
