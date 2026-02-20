import Bottleneck from 'bottleneck';

/**
 * Pre-configured rate limiter for handelsregister.de portal.
 *
 * Configured for the official 60 requests per hour limit:
 * - reservoir: 60 (max tokens in bucket)
 * - reservoirRefreshAmount: 60 (refill to 60 every hour)
 * - reservoirRefreshInterval: 3_600_000ms (1 hour)
 * - minTime: 61_000ms (61 seconds safety margin between requests)
 * - maxConcurrent: 1 (sequential processing only)
 */
export const limiter = new Bottleneck({
  reservoir: 60,
  reservoirRefreshAmount: 60,
  reservoirRefreshInterval: 3_600_000, // 1 hour in ms
  minTime: 61_000, // 61 seconds between requests (safety margin above 60 req/hr)
  maxConcurrent: 1,
});

/**
 * Factory function for creating rate limiters with custom rates.
 * Useful for testing with faster rates or different API endpoints.
 *
 * @param reqPerHour - Maximum requests per hour
 * @returns Configured Bottleneck instance
 */
export function createLimiter(reqPerHour: number): Bottleneck {
  const minTimeBetweenRequests = Math.ceil((3_600_000 / reqPerHour) * 1.02); // 2% safety margin
  return new Bottleneck({
    reservoir: reqPerHour,
    reservoirRefreshAmount: reqPerHour,
    reservoirRefreshInterval: 3_600_000,
    minTime: minTimeBetweenRequests,
    maxConcurrent: 1,
  });
}
