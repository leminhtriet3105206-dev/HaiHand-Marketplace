import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

// Shrink and re-encode a picked photo before upload. A phone photo is often 4000px and 3–8 MB;
// after this step it is usually 100–400 KB, so uploads are faster, use less mobile data,
// stay under the server's 5 MB limit, and Cloudinary stores (and serves) much smaller files.
// The database itself only keeps the image URL.
export const IMAGE_PRESETS = {
  avatar: { maxSize: 512, compress: 0.7 },   // shown at ≤ 100px, square
  chat: { maxSize: 1280, compress: 0.7 },    // full-screen view on a phone
  search: { maxSize: 1280, compress: 0.7 },  // enough detail for image search
} as const;

export type PreparedImage = { uri: string; width: number; height: number; base64?: string };

export async function prepareImage(
  uri: string,
  { maxSize, compress }: { maxSize: number; compress: number },
  options: { base64?: boolean } = {},
): Promise<PreparedImage> {
  // Decoding with maxWidth/maxHeight only scales down and keeps the aspect ratio.
  const image = await ImageManipulator.manipulate(uri, { maxWidth: maxSize, maxHeight: maxSize }).renderAsync();
  // JPEG also drops EXIF metadata such as GPS location from the original photo.
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: options.base64 });
  return { uri: saved.uri, width: saved.width, height: saved.height, base64: saved.base64 };
}

// FormData file part for React Native (native) or a Blob (web).
export async function imageFormPart(prepared: PreparedImage, name: string): Promise<Blob> {
  if (Platform.OS === 'web') return await (await fetch(prepared.uri)).blob();
  return { uri: prepared.uri, name, type: 'image/jpeg' } as unknown as Blob;
}
