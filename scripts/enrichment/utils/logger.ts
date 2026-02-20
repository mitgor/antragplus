import winston from 'winston';
import fs from 'fs';
import path from 'path';

// Ensure log directory exists
const LOG_DIR = 'data/enrichment';
const LOG_FILE = path.join(LOG_DIR, 'enrichment.log');

try {
  fs.mkdirSync(LOG_DIR, { recursive: true });
} catch {
  // Directory already exists or cannot be created; logger will handle errors
}

const { combine, timestamp, colorize, printf } = winston.format;

const logFormat = printf(({ level, message, timestamp: ts }) => {
  return `[${ts}] ${level.toUpperCase()}: ${message}`;
});

/**
 * Structured logger for the enrichment pipeline.
 *
 * Writes to:
 * - Console (colorized, timestamp)
 * - data/enrichment/enrichment.log (plain text, persistent)
 *
 * Log format: [2026-02-20T14:30:00] INFO: Processing feder-consulting-gmbh (45/78)
 * Levels: error, warn, info, debug
 */
export const logger = winston.createLogger({
  level: 'debug',
  format: combine(
    timestamp({ format: 'YYYY-MM-DDTHH:mm:ss' }),
    logFormat
  ),
  transports: [
    new winston.transports.Console({
      format: combine(
        timestamp({ format: 'YYYY-MM-DDTHH:mm:ss' }),
        colorize({ all: true }),
        logFormat
      ),
    }),
    new winston.transports.File({
      filename: LOG_FILE,
      format: combine(
        timestamp({ format: 'YYYY-MM-DDTHH:mm:ss' }),
        logFormat
      ),
    }),
  ],
});
