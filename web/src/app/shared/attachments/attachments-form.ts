import type { Attachment } from '../../core/models';

// The same limits the server enforces. Checking here only saves a wasted upload and gives a friendlier message.
export const MAX_BYTES = 10 * 1024 * 1024;
export const ALLOWED_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const ACCEPT = ALLOWED_TYPES.join(',');

const EXTENSION_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

export const isImage = (mime: string): boolean => mime.startsWith('image/');
export const isPdf = (mime: string): boolean => mime === 'application/pdf';

// "850 KB", "1.2 MB"
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;
}

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
};

// The kind of file, from what the browser says, or from the name if the browser says nothing.
export function typeOf(file: { name: string; type: string }): string {
  return file.type || EXTENSION_TYPES[extensionOf(file.name)] || '';
}

// null = fine; otherwise a sentence for the person.
export function checkFile(file: { name: string; size: number; type: string }): string | null {
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > MAX_BYTES) return `${file.name} is too big (${formatSize(file.size)}). The limit is ${formatSize(MAX_BYTES)}.`;
  const type = typeOf(file);
  if (/^image\/hei[cf]/.test(type) || /\.(heic|heif)$/i.test(file.name)) {
    return `${file.name} is an iPhone HEIC photo, which cannot be shown here. Pick it again from the photo library (it converts to JPG) or set the camera to "Most Compatible".`;
  }
  if (!ALLOWED_TYPES.includes(type)) return `${file.name} is not a JPG, PNG or WebP picture or a PDF.`;
  return null;
}

export interface UploadPlan<T> {
  accepted: T[];
  problems: string[];
}

// Which of the chosen files will be sent, and what to tell the person about the rest.
export function planUploads<T extends { name: string; size: number; type: string }>(
  files: readonly T[],
  alreadyThere: number,
  maxPerOwner: number,
): UploadPlan<T> {
  const accepted: T[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const problem = checkFile(file);
    if (problem) problems.push(problem);
    else if (alreadyThere + accepted.length >= maxPerOwner) {
      problems.push(`${file.name} was not added: up to ${maxPerOwner} files can be attached here.`);
    } else accepted.push(file);
  }
  return { accepted, problems };
}

export function uploaderName(a: Pick<Attachment, 'uploadedBy'>): string {
  const by = a.uploadedBy;
  if (!by) return '';
  return typeof by === 'string' ? '' : by.name;
}

// "Added by Sara on 5 Nov" would be built in the template; this is only the part that can be empty.
export const addedByText = (a: Pick<Attachment, 'uploadedBy'>): string => {
  const name = uploaderName(a);
  return name ? `by ${name}` : '';
};
