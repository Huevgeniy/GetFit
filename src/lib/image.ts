/**
 * Подготовка фото для ИИ: HEIC/HEIF → JPEG, уменьшение больших снимков.
 * Общий модуль для InBody и распознавания еды по фото.
 */

export interface PreparedImage {
  dataUrl: string;
  mimeType: string;
}

export interface PrepareImageOptions {
  /** Максимальная длина большой стороны после уменьшения. */
  maxSide?: number;
  /** Исходный файл больше этого размера не принимаем. */
  maxBytes?: number;
  /** Качество JPEG при пересохранении. */
  quality?: number;
}

const DEFAULT_MAX_SIDE = 2000;
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
const DEFAULT_QUALITY = 0.9;
const RESIZE_ABOVE_BYTES = 1.5 * 1024 * 1024;

const SCAN_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif';

const readFileAsDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл.'));
    reader.readAsDataURL(blob);
  });

const fileExtension = (name: string): string =>
  name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';

const isHeicFile = (file: File): boolean =>
  /^image\/hei[cf]/i.test(file.type) || ['heic', 'heif'].includes(fileExtension(file.name));

const mimeFromFile = (file: File): string => {
  if (file.type) return file.type.toLowerCase();
  const extension = fileExtension(file.name);
  if (extension === 'png') return 'image/png';
  if (extension === 'webp') return 'image/webp';
  if (extension === 'gif') return 'image/gif';
  if (extension === 'heic' || extension === 'heif') return 'image/heic';
  return 'image/jpeg';
};

export const formatFileSize = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
};

/**
 * Готовит фото к отправке в ИИ. HEIC переводит в JPEG, большие снимки
 * уменьшает, чтобы не упереться в лимит запроса и не потерять текст.
 */
export async function prepareImageForAI(
  file: File,
  options: PrepareImageOptions = {},
): Promise<PreparedImage> {
  const maxSide = options.maxSide ?? DEFAULT_MAX_SIDE;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const quality = options.quality ?? DEFAULT_QUALITY;

  if (file.size > maxBytes) {
    throw new Error('Файл больше 20 МБ. Выбери фото меньшего размера или сделай скриншот.');
  }

  let source: Blob = file;
  let mimeType = mimeFromFile(file);

  if (isHeicFile(file)) {
    try {
      const heic2any = (await import('heic2any')).default;
      const converted = await heic2any({ blob: file, toType: 'image/jpeg', quality });
      source = Array.isArray(converted) ? converted[0] : converted;
      mimeType = 'image/jpeg';
    } catch {
      throw new Error('Не удалось открыть HEIC/HEIF. Пересохрани фото в JPEG или сделай скриншот.');
    }
  }

  if (!SCAN_MIME_TYPES.has(mimeType)) {
    throw new Error('Поддерживаются фото JPG, PNG, WebP и HEIC. Другие форматы не открываются.');
  }

  let bitmap: ImageBitmap;
  try {
    try {
      bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
    } catch {
      bitmap = await createImageBitmap(source);
    }
  } catch {
    throw new Error('Не удалось открыть изображение. Попробуй другой файл или сделай скриншот.');
  }

  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const needsResize = scale < 1 || source.size > RESIZE_ABOVE_BYTES;
  if (!needsResize) {
    bitmap.close?.();
    return { dataUrl: await readFileAsDataUrl(source), mimeType };
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close?.();
    throw new Error('Браузер не смог подготовить изображение.');
  }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  return { dataUrl: canvas.toDataURL('image/jpeg', quality), mimeType: 'image/jpeg' };
}
