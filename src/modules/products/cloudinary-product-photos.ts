import { basename, extname } from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { CLOUDINARY_PRODUCT_FOLDER } from './constants/catalog.constants';

function getPublicId(fileName: string): string {
  return `${CLOUDINARY_PRODUCT_FOLDER}/${basename(fileName, extname(fileName))}`;
}

export function getCloudinaryProductPhotoUrl(
  fileName: string,
  storedUrl: string,
): URL | undefined {
  const url = URL.parse(storedUrl);
  if (
    url?.origin !== 'https://res.cloudinary.com' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return;
  }

  const match = /^\/([\w-]+)\/image\/upload\/(?:v\d+\/)?(.+)$/.exec(
    url.pathname,
  );
  const cloudName = cloudinary.config().cloud_name;
  if (!match || (cloudName && match[1] !== cloudName)) return;
  if (match[2] !== `${getPublicId(fileName)}${extname(fileName)}`) return;
  return url;
}

export async function uploadCloudinaryProductPhoto(
  fileName: string,
  buffer: Buffer,
): Promise<{ url: string; remove: () => Promise<unknown> }> {
  const { cloud_name: cloudName } = cloudinary.config();
  if (!process.env.CLOUDINARY_URL || !cloudName) {
    throw new Error('Cloudinary product storage is not configured');
  }

  const publicId = getPublicId(fileName);
  const result = await new Promise<{
    secure_url: string;
    public_id: string;
    existing?: boolean;
  }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: 'image',
        asset_folder: CLOUDINARY_PRODUCT_FOLDER,
        public_id: publicId,
        overwrite: false,
        timeout: 15_000,
      },
      (error, uploaded) => {
        if (error || !uploaded) {
          reject(
            new Error('Cloudinary did not confirm the photo upload', {
              cause: error,
            }),
          );
          return;
        }
        resolve(uploaded);
      },
    );
    stream.once('error', reject);
    stream.end(buffer);
  });

  const url = getCloudinaryProductPhotoUrl(fileName, result.secure_url);
  if (result.public_id !== publicId || !url) {
    throw new Error('Unexpected Cloudinary product photo response');
  }

  return {
    url: url.href,
    async remove() {
      if (!result.existing) {
        await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
      }
    },
  };
}
