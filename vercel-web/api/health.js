export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).json({
    ok: true,
    service: 'pocketcloud-web',
    version: '1.0.0',
    mode: 'portal',
    timestamp: new Date().toISOString()
  });
}
