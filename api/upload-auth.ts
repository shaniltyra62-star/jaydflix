import { handleUploadAuthRequest } from './_lib/cinevaApi';

export default async function handler(req: any, res: any) {
  await handleUploadAuthRequest(req, res);
}
