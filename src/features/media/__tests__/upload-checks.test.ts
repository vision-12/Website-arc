import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { processImage } from '../process';
import { cleanFilename, MAX_IMAGE_EDGE } from '../schema';
import { pdfIsRisky, sniffUpload } from '../validate';

const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));
const pdf = (body: string) =>
  bytes(
    `%PDF-1.7\n1 0 obj\n<< /Type /Catalog ${body} >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`,
  );

async function jpegWithGps(width = 64, height = 48): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#3a6' } })
    .jpeg()
    .withExif({
      IFD0: { Make: 'TestCam', Model: 'Phone' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '0/1 20/1 0/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '32/1 35/1 0/1',
      },
    })
    .toBuffer();
}

describe('sniffUpload — content decides, not the name (spec §4.2, §8.3 fixtures)', () => {
  it('accepts a real JPEG declared as a JPEG', async () => {
    expect(await sniffUpload(await jpegWithGps(), 'image/jpeg')).toEqual({
      ok: true,
      mime: 'image/jpeg',
    });
  });

  it('accepts a photo whose real format differs from its name, and records the real format', async () => {
    const png = await sharp({ create: { width: 8, height: 8, channels: 4, background: '#fff' } })
      .png()
      .toBuffer();
    expect(await sniffUpload(png, 'image/jpeg')).toEqual({ ok: true, mime: 'image/png' });
  });

  it('rejects a renamed program', async () => {
    const exe = new Uint8Array(512);
    exe.set(bytes('MZ'), 0);
    exe.set(bytes('PE\0\0'), 128);
    exe[60] = 128;
    const result = await sniffUpload(exe, 'image/jpeg');
    expect(result.ok).toBe(false);
  });

  it('rejects plain text and HTML pretending to be a PDF', async () => {
    expect(
      (await sniffUpload(bytes('<html><script>alert(1)</script></html>'), 'application/pdf')).ok,
    ).toBe(false);
  });

  it('rejects a photo declared as a PDF', async () => {
    expect((await sniffUpload(await jpegWithGps(), 'application/pdf')).ok).toBe(false);
  });

  it('accepts a plain PDF', async () => {
    expect(await sniffUpload(pdf('/Pages 2 0 R'), 'application/pdf')).toEqual({
      ok: true,
      mime: 'application/pdf',
    });
  });

  it.each([
    ['JavaScript action', '/OpenAction << /S /JavaScript /JS (app.alert(1)) >>'],
    ['escaped JavaScript name', '/OpenAction << /S /J#61vaScript /J#53 (x) >>'],
    ['launch action', '/OpenAction << /S /Launch /F (cmd.exe) >>'],
    ['embedded file', '/Names << /EmbeddedFiles 3 0 R >>'],
    ['form submission', '/AA << /S /SubmitForm >>'],
  ])('rejects a PDF with a %s', async (_label, body) => {
    expect(pdfIsRisky(pdf(body))).toBe(true);
    const result = await sniffUpload(pdf(body), 'application/pdf');
    expect(result).toMatchObject({ ok: false });
  });
});

describe('processImage — fresh encode, no metadata, upright, capped (spec §4.2)', () => {
  it('strips EXIF and GPS', async () => {
    const input = await jpegWithGps();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const out = await processImage(input, 'image/jpeg');
    const meta = await sharp(out.bytes).metadata();
    expect(meta.exif).toBeUndefined();
    expect(out.bytes.includes(Buffer.from('TestCam'))).toBe(false);
  });

  it('drops anything appended to the image (polyglot)', async () => {
    const polyglot = Buffer.concat([
      await jpegWithGps(),
      Buffer.from('<html><script>alert(1)</script>PK\u0003\u0004'),
    ]);
    expect((await sniffUpload(polyglot, 'image/jpeg')).ok).toBe(true);
    const out = await processImage(polyglot, 'image/jpeg');
    expect(out.bytes.includes(Buffer.from('<script>'))).toBe(false);
  });

  it('caps the long edge and keeps the aspect ratio', async () => {
    const big = await sharp({
      create: { width: 4000, height: 2000, channels: 3, background: '#000' },
    })
      .jpeg()
      .toBuffer();
    const out = await processImage(big, 'image/jpeg');
    expect(out.width).toBe(MAX_IMAGE_EDGE);
    expect(out.height).toBe(MAX_IMAGE_EDGE / 2);
  });

  it('turns photos upright from their EXIF orientation', async () => {
    const sideways = await sharp({
      create: { width: 40, height: 20, channels: 3, background: '#000' },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const out = await processImage(sideways, 'image/jpeg');
    expect([out.width, out.height]).toEqual([20, 40]);
  });

  it('makes a small placeholder and a blurhash', async () => {
    const out = await processImage(await jpegWithGps(), 'image/jpeg');
    expect(out.lqip).toMatch(/^data:image\/webp;base64,/);
    expect(out.lqip.length).toBeLessThanOrEqual(1500);
    expect(out.blurhash.length).toBeGreaterThan(6);
  });

  it('refuses a file that only looks like an image', async () => {
    const truncated = (await jpegWithGps()).subarray(0, 40);
    await expect(processImage(truncated, 'image/jpeg')).rejects.toThrow();
  });
});

describe('cleanFilename', () => {
  it.each([
    ['C:\\Users\\me\\Sports day.jpg', 'Sports day.jpg'],
    ['../../etc/passwd', 'passwd'],
    ['<img src=x onerror=alert(1)>.png', 'img src=x onerror=alert(1).png'],
    ['', 'file'],
  ])('%s → %s', (input, expected) => expect(cleanFilename(input)).toBe(expected));
});
