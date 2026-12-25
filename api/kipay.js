// Vercel Serverless Function: /api/kipay
// Proxy aman untuk menghindari CORS saat memanggil API KiPay dari browser.

const DEFAULT_API_KEY = "qpg_pub_mleOB-3QupIIZ3UeC3u7saqCfbylnzlD";

export default async function handler(req, res) {
  const apiKey = process.env.KIPAY_API_KEY || DEFAULT_API_KEY;
  const baseUrl = `https://api.kipay.biz.id/api/pay/${encodeURIComponent(apiKey)}/transactions`;

  if (req.method === "POST") {
    try {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const amount = Math.round(Number(body.amount));
      const note = body.note ? String(body.note).slice(0, 120) : "";

      if (!Number.isFinite(amount) || amount < 100) {
        return res.status(400).json({ message: "Nominal (amount) tidak valid." });
      }

      const upstream = await fetch(baseUrl, {
        method: "POST",
        headers: {
          "Accept": "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ amount, note }),
      });

      const data = await upstream.json().catch(() => ({ message: "Respons KiPay bukan JSON." }));
      return res.status(upstream.status).json(data);
    } catch (err) {
      return res.status(502).json({ message: "Gagal menghubungi server KiPay.", detail: String(err.message || err) });
    }
  }

  if (req.method === "GET") {
    const trxId = String(req.query.trx_id || "").replace(/[^A-Za-z0-9_\-]/g, "");
    if (!trxId) {
      return res.status(400).json({ message: "Parameter trx_id wajib diisi." });
    }

    try {
      const upstream = await fetch(`${baseUrl}/${encodeURIComponent(trxId)}`, {
        headers: { "Accept": "application/json" },
      });
      const data = await upstream.json().catch(() => ({ message: "Respons KiPay bukan JSON." }));
      return res.status(upstream.status).json(data);
    } catch (err) {
      return res.status(502).json({ message: "Gagal cek status ke KiPay.", detail: String(err.message || err) });
    }
  }

  res.setHeader("Allow", "GET, POST");
  return res.status(405).json({ message: "Method tidak diizinkan." });
}
