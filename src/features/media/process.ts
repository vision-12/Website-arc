import 'server-only';
import { encode } from 'blurhash';
import sharp from 'sharp';
import { MAX_IMAGE_EDGE, type MediaMime } from './schema';

export interface ProcessedImage {
  bytes: Buffer;
  mime: MediaMime;
  width: number;
  height: number;
  lqip: string;
  blurhash: string;
}

/** Refuse decompression bombs: 100 megapixels is far beyond any phone camera. */
const PIXEL_LIMIT = 100_000_000;

/**
 * Re-encodes an uploaded photo (spec §4.2): turned upright from its EXIF orientation, capped at a
 * 2,560 px long edge, and written out fresh. Re-encoding drops every metadata block (EXIF, GPS,
 * XMP, comments) and anything appended to the file, so polyglots don't survive. Also makes the tiny
 * blurred placeholder shown while the photo loads.
 */
export async function processImage(input: Uint8Array, mime: MediaMime): Promise<ProcessedImage> {
  const animated = mime === 'image/gif';
  const base = sharp(input, { failOn: 'error', limitInputPixels: PIXEL_LIMIT, animated })
    .rotate()
    .resize({
      width: MAX_IMAGE_EDGE,
      height: MAX_IMAGE_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    });

  const encoded =
    mime === 'image/png'
      ? base.png({ compressionLevel: 9, palette: false })
      : mime === 'image/webp'
        ? base.webp({ quality: 82 })
        : mime === 'image/avif'
          ? base.avif({ quality: 55 })
          : mime === 'image/gif'
            ? base.gif()
            : base.jpeg({ quality: 82, mozjpeg: true });
  const { data: bytes, info } = await encoded.toBuffer({ resolveWithObject: true });
  const height = animated && info.pageHeight ? info.pageHeight : info.height;

  const still = sharp(bytes, { failOn: 'error', pages: 1 });
  const [lqipBytes, raw] = await Promise.all([
    still.clone().resize(16, 16, { fit: 'inside' }).webp({ quality: 40 }).toBuffer(),
    still
      .clone()
      .resize(32, 32, { fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
  ]);

  return {
    bytes,
    mime,
    width: info.width,
    height,
    lqip: `data:image/webp;base64,${lqipBytes.toString('base64')}`,
    blurhash: encode(new Uint8ClampedArray(raw.data), raw.info.width, raw.info.height, 4, 3),
  };
}
