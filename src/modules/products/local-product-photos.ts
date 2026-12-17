import { dirname, resolve } from 'node:path';
import { getProductUploadDirectory } from './constants/catalog.constants';

export interface StoredMediaFile {
  path: string;
  contentType: 'image/jpeg' | 'image/png';
}

export function getLocalProductPhoto(
  fileName: string,
): StoredMediaFile | undefined {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png)$/.test(
      fileName,
    )
  ) {
    return;
  }

  const uploadDirectory = getProductUploadDirectory();
  const filePath = resolve(uploadDirectory, fileName);
  if (dirname(filePath) !== uploadDirectory) return;

  return {
    path: filePath,
    contentType: fileName.endsWith('.png') ? 'image/png' : 'image/jpeg',
  };
}
