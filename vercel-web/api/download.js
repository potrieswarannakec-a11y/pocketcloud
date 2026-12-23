// Direct same-origin download endpoint for PocketCloud Host (.zip)
// Streams the archive straight from pocketcloud-eosin.vercel.app with zero redirect.
const UPSTREAM_ZIP_URL =
  'https://codeload.github.com/potrieswarannakec-a11y/pocketcloud/zip/refs/heads/main';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const upstream = await fetch(UPSTREAM_ZIP_URL, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: { 'User-Agent': 'PocketCloud-Portal' },
      redirect: 'follow'
    });

    if (!upstream.ok) {
      res.status(502).json({ error: 'Download temporarily unavailable' });
      return;
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="pocketcloud.zip"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');

    const len = upstream.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);

    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Length', String(buffer.length));
    res.status(200).send(buffer);
  } catch (err) {
    res.status(502).json({ error: 'Failed to prepare download' });
  }
};
