/** Starting points for Admin › Email: ready-to-send Indonesian copy the admin edits before sending. */

export const EMAIL_TEMPLATE_IDS = ['promo', 'feature', 'comeback', 'blank'] as const
export type EmailTemplateId = (typeof EMAIL_TEMPLATE_IDS)[number]

export interface EmailTemplate {
  id: EmailTemplateId
  subject: string
  html: string
}

const BRAND = '#6558f5'
const NAME = '{{{contact.first_name|Kak}}}'

/** Email-safe frame: one centered table, inline styles only, since mail apps drop <style> and modern CSS. */
function layout(body: string, button: { label: string; href: string } | null): string {
  const cta = button
    ? `<tr><td style="padding:8px 32px 32px" align="center"><a href="${button.href}" style="display:inline-block;padding:14px 28px;border-radius:10px;background:${BRAND};color:#ffffff;font:bold 16px Arial,sans-serif;text-decoration:none">${button.label}</a></td></tr>`
    : ''
  return `<!doctype html>
<html lang="id">
<body style="margin:0;padding:0;background:#f4f4f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f8;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px">
<tr><td style="padding:28px 32px 0;font:bold 22px Arial,sans-serif;color:${BRAND}">Carousely</td></tr>
<tr><td style="padding:16px 32px 8px;font:16px/1.6 Arial,sans-serif;color:#1f1f2e">
${body}
</td></tr>
${cta}
</table>
<p style="margin:16px 0 0;font:12px/1.5 Arial,sans-serif;color:#8a8a99">Kamu menerima email ini karena terdaftar di Carousely.</p>
</td></tr>
</table>
</body>
</html>`
}

export function emailTemplates(siteUrl: string): EmailTemplate[] {
  const url = (path: string) => new URL(path, siteUrl).toString()
  return [
    {
      id: 'promo',
      subject: 'Diskon khusus buat kamu, berlaku sampai akhir bulan',
      html: layout(
        `<p style="margin:0 0 16px">Halo ${NAME},</p>
<p style="margin:0 0 16px">Konten Instagram yang rapi butuh waktu. Biar Carousely yang bantu bikin ide, caption, dan carousel, kamu tinggal cek dan posting.</p>
<p style="margin:0 0 16px">Bulan ini ada diskon <strong>20%</strong> untuk langganan baru. Pakai kode ini saat bayar:</p>
<p style="margin:0 0 16px;text-align:center"><span style="display:inline-block;padding:10px 20px;border:2px dashed ${BRAND};border-radius:10px;font:bold 20px 'Courier New',monospace;letter-spacing:2px;color:${BRAND}">KODEPROMO</span></p>
<p style="margin:0">Kode berlaku sampai akhir bulan dan sekali pakai per akun.</p>`,
        { label: 'Pakai diskonnya', href: url('/langganan') },
      ),
    },
    {
      id: 'feature',
      subject: 'Ada yang baru di Carousely',
      html: layout(
        `<p style="margin:0 0 16px">Halo ${NAME},</p>
<p style="margin:0 0 16px">Kami baru menambahkan fitur supaya bikin konten makin cepat:</p>
<ul style="margin:0 0 16px;padding-left:20px">
<li style="margin:0 0 8px"><strong>Nama fitur</strong>: satu kalimat manfaatnya buat kamu.</li>
<li style="margin:0 0 8px"><strong>Nama fitur</strong>: satu kalimat manfaatnya buat kamu.</li>
</ul>
<p style="margin:0">Coba sekarang, langsung dari dashboard kamu.</p>`,
        { label: 'Coba sekarang', href: url('/buat') },
      ),
    },
    {
      id: 'comeback',
      subject: 'Kontenmu sudah lama nggak update, yuk lanjut lagi',
      html: layout(
        `<p style="margin:0 0 16px">Halo ${NAME},</p>
<p style="margin:0 0 16px">Sudah lama kamu nggak mampir. Akun yang rutin posting lebih mudah diingat pelanggan, dan Carousely bisa bantu kamu mulai lagi dalam beberapa menit.</p>
<p style="margin:0 0 16px">Ketik satu topik, Carousely susun ide, caption, dan slide carouselnya. Kamu tinggal edit dan jadwalkan.</p>
<p style="margin:0">Kami tunggu postingan berikutnya ya.</p>`,
        { label: 'Buat konten sekarang', href: url('/buat') },
      ),
    },
    {
      id: 'blank',
      subject: '',
      html: layout(`<p style="margin:0 0 16px">Halo ${NAME},</p>
<p style="margin:0">Tulis isi email di sini.</p>`, null),
    },
  ]
}
