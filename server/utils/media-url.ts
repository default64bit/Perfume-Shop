/** The browser URL of a public object: the media origin (`public.mediaBaseUrl`, already ending in the bucket) plus its key. */
export const publicMediaUrl = (mediaBaseUrl: string, objectKey: string) => `${mediaBaseUrl.replace(/\/+$/, "")}/${objectKey.replace(/^\/+/, "")}`;
