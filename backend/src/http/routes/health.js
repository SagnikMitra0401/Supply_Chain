import { Router } from 'express';

export function createHealthRouter({ logger, checkDatabase }) {
  const router = Router();

  router.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'control-tower-api',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/ready', async (req, res) => {
    const timestamp = new Date().toISOString();
    try {
      const { latencyMs } = await checkDatabase();
      res.json({
        status: 'ok',
        checks: { mongodb: { status: 'ok', latencyMs } },
        timestamp,
      });
    } catch {
      logger.warn('readiness check failed', { requestId: req.requestId });
      res.status(503).json({
        status: 'degraded',
        checks: { mongodb: { status: 'unavailable' } },
        timestamp,
      });
    }
  });

  return router;
}
